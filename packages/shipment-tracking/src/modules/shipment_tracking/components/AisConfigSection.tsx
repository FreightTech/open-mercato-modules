'use client'

import * as React from 'react'
import { apiCallOrThrow } from '@freighttech/ui/backend/utils/apiCall'
import { flash } from '@freighttech/ui/backend/FlashMessages'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@freighttech/ui/primitives/button'
import { Input } from '@freighttech/ui/primitives/input'
import { Label } from '@freighttech/ui/primitives/label'
import { Checkbox } from '@freighttech/ui/primitives/checkbox'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@freighttech/ui/primitives/card'
import { Badge } from '@freighttech/ui/primitives/badge'
import { Loader2, Satellite } from 'lucide-react'

type AisConfigData = {
  id: string
  organizationId: string
  tenantId: string
  isEnabled: boolean
  baseUrl: string
  backend: string
  createdAt: string
  updatedAt: string
} | null

type AisFormState = {
  isEnabled: boolean
  apiKey: string
  baseUrl: string
}

const emptyForm: AisFormState = {
  isEnabled: false,
  apiKey: '',
  baseUrl: '',
}

/**
 * AIS vessel-fallback credentials — the last-resort tracking provider. Resolves a
 * leg's vessel in the Octopus AIS aggregator and reports its position (and, later,
 * ETA) when no carrier or aggregator feed is available. One config per
 * organization/tenant; the API key is write-only (never returned) and encrypted
 * at rest.
 */
export function AisConfigSection() {
  const t = useT()
  const [config, setConfig] = React.useState<AisConfigData>(null)
  const [form, setForm] = React.useState<AisFormState>(emptyForm)
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)

  const fetchConfig = React.useCallback(async () => {
    setLoading(true)
    try {
      const { result } = await apiCallOrThrow<{ config: AisConfigData }>(
        '/api/shipment_tracking/ais-configs',
      )
      setConfig(result?.config ?? null)
      if (result?.config) {
        setForm({
          isEnabled: result.config.isEnabled,
          apiKey: '', // key is never returned from the API
          baseUrl: result.config.baseUrl,
        })
      } else {
        setForm(emptyForm)
      }
    } catch {
      setConfig(null)
      setForm(emptyForm)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    fetchConfig()
  }, [fetchConfig])

  const handleSave = React.useCallback(async () => {
    const baseUrl = form.baseUrl.trim()
    if (!baseUrl) {
      flash(
        t('shipment_tracking.ais_config.validation.baseUrlRequired', 'API base URL is required'),
        'error',
      )
      return
    }
    // Key required to create; on edit an empty field keeps the stored key.
    if (!config && !form.apiKey) {
      flash(
        t('shipment_tracking.ais_config.validation.keyRequired', 'API key is required'),
        'error',
      )
      return
    }

    setSaving(true)
    try {
      const body: Record<string, unknown> = {
        isEnabled: form.isEnabled,
        baseUrl,
        apiKey: form.apiKey ? form.apiKey : '__UNCHANGED__',
      }

      await apiCallOrThrow('/api/shipment_tracking/ais-configs', {
        method: 'PUT',
        body: JSON.stringify(body),
      })

      flash(t('shipment_tracking.ais_config.flash.saved', 'AIS fallback configuration saved'), 'success')
      fetchConfig()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save'
      flash(message, 'error')
    } finally {
      setSaving(false)
    }
  }, [form, config, t, fetchConfig])

  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault()
        handleSave()
      }
    },
    [handleSave],
  )

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Satellite className="h-5 w-5" />
            {t('shipment_tracking.ais_config.title', 'AIS Vessel Fallback')}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Satellite className="h-5 w-5" />
            <CardTitle>{t('shipment_tracking.ais_config.title', 'AIS Vessel Fallback')}</CardTitle>
          </div>
          <div className="flex items-center gap-2">
            {config ? (
              <>
                <Badge variant="outline">
                  {t('shipment_tracking.ais_config.status.configured', 'Configured')}
                </Badge>
                <Badge variant={config.isEnabled ? 'default' : 'secondary'}>
                  {config.isEnabled
                    ? t('shipment_tracking.ais_config.status.enabled', 'Enabled')
                    : t('shipment_tracking.ais_config.status.disabled', 'Disabled')}
                </Badge>
              </>
            ) : (
              <Badge variant="secondary">
                {t('shipment_tracking.ais_config.status.notConfigured', 'Not Configured')}
              </Badge>
            )}
          </div>
        </div>
        <CardDescription>
          {t(
            'shipment_tracking.ais_config.description',
            'Configure the Octopus AIS aggregator to enable vessel-position fallback tracking. Used as a last resort — only when a leg has no carrier or aggregator feed. Reports the vessel’s position; it does not replace a carrier milestone feed.',
          )}
        </CardDescription>
      </CardHeader>
      <CardContent onKeyDown={handleKeyDown}>
        <div className="grid gap-4">
          <div className="flex items-center gap-2">
            <Checkbox
              id="aisEnabled"
              checked={form.isEnabled}
              onCheckedChange={(checked) => setForm((prev) => ({ ...prev, isEnabled: checked === true }))}
            />
            <Label htmlFor="aisEnabled" className="cursor-pointer font-medium">
              {t('shipment_tracking.ais_config.fields.isEnabled', 'Enable AIS Fallback')}
            </Label>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="aisBaseUrl">
              {t('shipment_tracking.ais_config.fields.baseUrl', 'API Base URL')}
            </Label>
            <Input
              id="aisBaseUrl"
              value={form.baseUrl}
              onChange={(e) => setForm((prev) => ({ ...prev, baseUrl: e.target.value }))}
              placeholder="https://octopus.internal/api"
            />
            <p className="text-xs text-muted-foreground">
              {t(
                'shipment_tracking.ais_config.hints.baseUrl',
                'The Octopus vessel-API base URL (the service exposing /vessel and /vessels/search).',
              )}
            </p>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="aisKey">
              {t('shipment_tracking.ais_config.fields.apiKey', 'API Key')}
            </Label>
            <Input
              id="aisKey"
              type="password"
              value={form.apiKey}
              onChange={(e) => setForm((prev) => ({ ...prev, apiKey: e.target.value }))}
              placeholder={config ? '••••••••' : 'Bearer key'}
            />
            <p className="text-xs text-muted-foreground">
              {t(
                'shipment_tracking.ais_config.hints.apiKey',
                'Sent as a Bearer token. Encrypted and stored securely. Leave blank to keep the current key.',
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <Button onClick={handleSave} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('shipment_tracking.ais_config.actions.save', 'Save Configuration')}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export default AisConfigSection

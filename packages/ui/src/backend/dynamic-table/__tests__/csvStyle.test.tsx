/**
 * @jest-environment jsdom
 *
 * 0.14.71 — `uiConfig.csvStyle`: a CSV a Polish Excel opens in columns (`;` between fields, `,` in numbers).
 * The decimal mark changes only in cells that are numbers; text that contains a dot stays as it is.
 */
import * as React from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import DynamicTable from '../DynamicTable'
import { downloadBlob, toCsv } from '../utils/exportTable'
import type { ColumnDef } from '../types/index'

jest.mock('../utils/exportTable', () => {
  const actual = jest.requireActual('../utils/exportTable')
  return { ...actual, downloadBlob: jest.fn() }
})
jest.mock('@freighttech/ui/backend/utils/apiCall', () => ({ apiCall: jest.fn().mockResolvedValue({ ok: false }) }))

describe('toCsv with a style', () => {
  const table = {
    headers: ['Client', 'Revenue', 'Note'],
    rows: [['Alfa; Beta', '1234.5', 'v1.2']],
    values: [['Alfa; Beta', 1234.5, 'v1.2']],
  }

  it('writes ; between fields and a decimal comma in number cells only', () => {
    const lines = toCsv(table, { delimiter: ';', decimal: ',' }).replace('\ufeff', '').split('\r\n')
    expect(lines[0]).toBe('Client;Revenue;Note')
    expect(lines[1]).toBe('"Alfa; Beta";1234,5;v1.2')
  })

  it('changes nothing without a style', () => {
    expect(toCsv(table).replace('\ufeff', '').split('\r\n')[1]).toBe('Alfa; Beta,1234.5,v1.2')
  })
})

describe('DynamicTable export with uiConfig.csvStyle', () => {
  const columns: ColumnDef[] = [
    { data: 'client', title: 'Client' },
    { data: 'revenue', title: 'Revenue', type: 'numeric' },
  ]
  const rows = [{ id: '1', client: 'Alfa', revenue: 1234.5 }]

  function Harness() {
    const tableRef = React.useRef<HTMLDivElement | null>(null)
    return (
      <I18nProvider locale="pl" dict={{}}>
        <DynamicTable {...({ data: rows, columns, tableRef, height: 300, uiConfig: { csvStyle: { delimiter: ';', decimal: ',' } } } as any)} />
      </I18nProvider>
    )
  }

  it('writes the file in that style', async () => {
    render(<Harness />)
    fireEvent.click(await screen.findByRole('button', { name: /more table actions/i }))
    fireEvent.click(document.querySelector('[data-toolbar-export]') as HTMLElement)
    fireEvent.click(document.querySelector('[data-toolbar-export-format="csv"]') as HTMLElement)
    await waitFor(() => expect(downloadBlob as jest.Mock).toHaveBeenCalled())
    const blob = (downloadBlob as jest.Mock).mock.calls[0][0] as Blob
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.readAsText(blob)
    })
    expect(text.replace('\ufeff', '').trim().split(/\r?\n/)).toEqual(['Client;Revenue', 'Alfa;1234,5'])
  })
})

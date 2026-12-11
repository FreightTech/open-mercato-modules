import { Migration } from '@mikro-orm/migrations';

/**
 * AIS fallback tracking (Phase 1 — config scaffold).
 *
 * Additive only:
 *  - `shipment_tracking_ais_configs`: per-tenant config for the `ais` fallback
 *    provider (encrypted api_key, base_url, backend). One row per org/tenant.
 *
 * No changes to existing tables; the `provider` enum gains `'ais'` in a later
 * phase. Existing rows are unaffected.
 */
export class Migration20261211090000_shipment_tracking_ais_config extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "shipment_tracking_ais_configs" (
      "id" uuid not null default gen_random_uuid(),
      "organization_id" uuid not null,
      "tenant_id" uuid not null,
      "is_enabled" boolean not null default false,
      "api_key" text not null,
      "base_url" text not null,
      "backend" text not null default 'octopus',
      "is_active" boolean not null default true,
      "created_at" timestamptz not null default now(),
      "updated_at" timestamptz not null default now(),
      "deleted_at" timestamptz null,
      constraint "shipment_tracking_ais_configs_pkey" primary key ("id")
    );`);
    this.addSql(`create index if not exists "st_ais_configs_org_tenant_idx" on "shipment_tracking_ais_configs" ("organization_id", "tenant_id");`);
    this.addSql(`create unique index if not exists "st_ais_configs_scope_unique" on "shipment_tracking_ais_configs" ("organization_id", "tenant_id");`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "shipment_tracking_ais_configs";`);
  }

}

import { Migration } from '@mikro-orm/migrations';

/**
 * ShipsGo fallback carrier filter (whitelist / blacklist).
 *
 * Additive only: two columns on `shipment_tracking_shipsgo_configs`.
 *  - `carrier_filter_mode` ('all' | 'allow' | 'deny'), default 'all'.
 *  - `carrier_filter_list` (jsonb array of lower-cased SCACs), default '[]'.
 *
 * Existing rows default to mode='all' (every carrier may use ShipsGo) — the
 * prior behaviour, so no backfill is needed.
 */
export class Migration20261231120000_shipsgo_carrier_filter extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table "shipment_tracking_shipsgo_configs" add column if not exists "carrier_filter_mode" text not null default 'all';`);
    this.addSql(`alter table "shipment_tracking_shipsgo_configs" add column if not exists "carrier_filter_list" jsonb not null default '[]';`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "shipment_tracking_shipsgo_configs" drop column if exists "carrier_filter_list";`);
    this.addSql(`alter table "shipment_tracking_shipsgo_configs" drop column if exists "carrier_filter_mode";`);
  }

}

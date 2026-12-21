import { Migration } from '@mikro-orm/migrations';

/**
 * AIS fallback tracking (Phase 3 — vessel hint on the job).
 *
 * Additive only: a provider='ais' leg has no carrier events to discover the
 * vessel from, so the job carries a vessel hint (name / IMO / MMSI) set at
 * creation. All nullable; existing rows and other providers are unaffected.
 */
export class Migration20261211091000_shipment_tracking_ais_job_vessel extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table "shipment_tracking_jobs" add column if not exists "vessel_name" text null;`);
    this.addSql(`alter table "shipment_tracking_jobs" add column if not exists "vessel_imo" text null;`);
    this.addSql(`alter table "shipment_tracking_jobs" add column if not exists "vessel_mmsi" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "shipment_tracking_jobs" drop column if exists "vessel_mmsi";`);
    this.addSql(`alter table "shipment_tracking_jobs" drop column if exists "vessel_imo";`);
    this.addSql(`alter table "shipment_tracking_jobs" drop column if exists "vessel_name";`);
  }

}

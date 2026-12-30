CREATE TYPE "public"."storage_kind" AS ENUM('disk', 'share', 'volume', 'storage_box', 'bucket', 'other');--> statement-breakpoint
ALTER TYPE "public"."metric" ADD VALUE 'network_in';--> statement-breakpoint
ALTER TYPE "public"."metric" ADD VALUE 'network_out';--> statement-breakpoint
ALTER TYPE "public"."source_kind" ADD VALUE 'hetzner';--> statement-breakpoint
ALTER TYPE "public"."source_object_kind" ADD VALUE 'server';--> statement-breakpoint
ALTER TYPE "public"."source_object_kind" ADD VALUE 'volume';--> statement-breakpoint
ALTER TYPE "public"."source_object_kind" ADD VALUE 'storage_box';--> statement-breakpoint
CREATE TABLE "service_storages" (
	"workspace_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"storage_id" uuid NOT NULL,
	CONSTRAINT "service_storages_service_id_storage_id_pk" PRIMARY KEY("service_id","storage_id")
);
--> statement-breakpoint
CREATE TABLE "storages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "storage_kind" NOT NULL,
	"device_id" uuid,
	"cluster_id" uuid,
	"location_id" uuid,
	"hardware_id" uuid,
	"capacity_bytes" bigint,
	"warn_at_percent" integer DEFAULT 80,
	"warn_at_bytes" bigint,
	"notes" text DEFAULT '' NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "checks" ADD COLUMN "storage_id" uuid;--> statement-breakpoint
ALTER TABLE "source_objects" ADD COLUMN "storage_id" uuid;--> statement-breakpoint
ALTER TABLE "service_storages" ADD CONSTRAINT "service_storages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_storages" ADD CONSTRAINT "service_storages_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_storages" ADD CONSTRAINT "service_storages_storage_id_storages_id_fk" FOREIGN KEY ("storage_id") REFERENCES "public"."storages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storages" ADD CONSTRAINT "storages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storages" ADD CONSTRAINT "storages_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storages" ADD CONSTRAINT "storages_cluster_id_clusters_id_fk" FOREIGN KEY ("cluster_id") REFERENCES "public"."clusters"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storages" ADD CONSTRAINT "storages_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storages" ADD CONSTRAINT "storages_hardware_id_hardware_id_fk" FOREIGN KEY ("hardware_id") REFERENCES "public"."hardware"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "service_storages_workspace_id_index" ON "service_storages" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "storages_workspace_id_index" ON "storages" USING btree ("workspace_id");--> statement-breakpoint
ALTER TABLE "checks" ADD CONSTRAINT "checks_storage_id_storages_id_fk" FOREIGN KEY ("storage_id") REFERENCES "public"."storages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_objects" ADD CONSTRAINT "source_objects_storage_id_storages_id_fk" FOREIGN KEY ("storage_id") REFERENCES "public"."storages"("id") ON DELETE set null ON UPDATE no action;
CREATE TYPE "public"."device_form" AS ENUM('physical', 'virtual', 'hosted');--> statement-breakpoint
CREATE TYPE "public"."device_role" AS ENUM('server', 'client', 'router', 'internet_gateway', 'switch', 'access_point', 'storage');--> statement-breakpoint
CREATE TYPE "public"."hardware_condition" AS ENUM('in_use', 'spare', 'broken', 'disposed');--> statement-breakpoint
CREATE TYPE "public"."network_kind" AS ENUM('lan', 'provider', 'vpn', 'internet');--> statement-breakpoint
CREATE TYPE "public"."scan_status" AS ENUM('pending', 'running', 'done', 'failed');--> statement-breakpoint
CREATE TABLE "devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"form" "device_form" NOT NULL,
	"roles" "device_role"[] NOT NULL,
	"location_id" uuid,
	"hardware_id" uuid,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "discovered_hosts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"mac" text NOT NULL,
	"addresses" text[] NOT NULL,
	"hostname" text DEFAULT '' NOT NULL,
	"ignored" boolean DEFAULT false NOT NULL,
	"device_id" uuid,
	"scan_id" uuid,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hardware" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"category" text NOT NULL,
	"manufacturer" text DEFAULT '' NOT NULL,
	"model" text DEFAULT '' NOT NULL,
	"serial_number" text DEFAULT '' NOT NULL,
	"purchase_date" date,
	"price_minor" bigint,
	"currency" text,
	"seller" text DEFAULT '' NOT NULL,
	"warranty_end" date,
	"location_id" uuid,
	"condition" "hardware_condition" DEFAULT 'in_use' NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "interfaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"network_id" uuid NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"mac" text,
	"hostname" text DEFAULT '' NOT NULL,
	"gateway" boolean DEFAULT false NOT NULL,
	"addresses" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "networks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "network_kind" NOT NULL,
	"ranges" text[] NOT NULL,
	"vlan_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"probe_id" uuid NOT NULL,
	"status" "scan_status" DEFAULT 'pending' NOT NULL,
	"ranges" text[] NOT NULL,
	"error" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "probes" ADD COLUMN "can_scan" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_hardware_id_hardware_id_fk" FOREIGN KEY ("hardware_id") REFERENCES "public"."hardware"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovered_hosts" ADD CONSTRAINT "discovered_hosts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovered_hosts" ADD CONSTRAINT "discovered_hosts_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovered_hosts" ADD CONSTRAINT "discovered_hosts_scan_id_scans_id_fk" FOREIGN KEY ("scan_id") REFERENCES "public"."scans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hardware" ADD CONSTRAINT "hardware_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hardware" ADD CONSTRAINT "hardware_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interfaces" ADD CONSTRAINT "interfaces_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interfaces" ADD CONSTRAINT "interfaces_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interfaces" ADD CONSTRAINT "interfaces_network_id_networks_id_fk" FOREIGN KEY ("network_id") REFERENCES "public"."networks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "networks" ADD CONSTRAINT "networks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scans" ADD CONSTRAINT "scans_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scans" ADD CONSTRAINT "scans_probe_id_probes_id_fk" FOREIGN KEY ("probe_id") REFERENCES "public"."probes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "devices_workspace_id_index" ON "devices" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "discovered_hosts_workspace_id_mac_index" ON "discovered_hosts" USING btree ("workspace_id","mac");--> statement-breakpoint
CREATE INDEX "hardware_workspace_id_index" ON "hardware" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "interfaces_workspace_id_index" ON "interfaces" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "interfaces_device_id_index" ON "interfaces" USING btree ("device_id");--> statement-breakpoint
CREATE UNIQUE INDEX "interfaces_one_gateway" ON "interfaces" USING btree ("network_id") WHERE "interfaces"."gateway";--> statement-breakpoint
CREATE UNIQUE INDEX "locations_name" ON "locations" USING btree ("workspace_id",lower("name"));--> statement-breakpoint
CREATE INDEX "networks_workspace_id_index" ON "networks" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "networks_one_internet" ON "networks" USING btree ("workspace_id") WHERE "networks"."kind" = 'internet';--> statement-breakpoint
CREATE INDEX "scans_workspace_id_index" ON "scans" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "scans_probe_id_index" ON "scans" USING btree ("probe_id");--> statement-breakpoint
-- Workspaces that exist already get what new ones start with.
INSERT INTO "locations" ("workspace_id", "name") SELECT "id", 'Home' FROM "workspaces";--> statement-breakpoint
INSERT INTO "networks" ("workspace_id", "name", "kind", "ranges") SELECT "id", 'Internet', 'internet', '{}' FROM "workspaces";

CREATE TYPE "public"."status" AS ENUM('ok', 'warning', 'down', 'affected', 'unknown', 'paused');--> statement-breakpoint
CREATE TABLE "checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"device_id" uuid,
	"service_id" uuid,
	"probe_id" uuid,
	"config" jsonb NOT NULL,
	"interval_seconds" integer NOT NULL,
	"state" "status",
	"failures" integer DEFAULT 0 NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"last_checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "clusters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"host_id" uuid,
	"parent_id" uuid,
	"managed_by_id" uuid,
	"urls" text[] NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "status_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"thing_id" uuid NOT NULL,
	"thing_name" text NOT NULL,
	"from" "status",
	"to" "status",
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "thing_statuses" (
	"thing_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"status" "status"
);
--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "node_of_id" uuid;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "runs_on_device_id" uuid;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "runs_on_cluster_id" uuid;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "current_node_id" uuid;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "paused" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "probes" ADD COLUMN "can_check" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "checks" ADD CONSTRAINT "checks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checks" ADD CONSTRAINT "checks_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checks" ADD CONSTRAINT "checks_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checks" ADD CONSTRAINT "checks_probe_id_probes_id_fk" FOREIGN KEY ("probe_id") REFERENCES "public"."probes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clusters" ADD CONSTRAINT "clusters_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_host_id_devices_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_parent_id_services_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_managed_by_id_services_id_fk" FOREIGN KEY ("managed_by_id") REFERENCES "public"."services"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "status_events" ADD CONSTRAINT "status_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "thing_statuses" ADD CONSTRAINT "thing_statuses_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "checks_workspace_id_index" ON "checks" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "clusters_workspace_id_index" ON "clusters" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "services_workspace_id_index" ON "services" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "status_events_workspace_id_at_index" ON "status_events" USING btree ("workspace_id","at");--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_node_of_id_clusters_id_fk" FOREIGN KEY ("node_of_id") REFERENCES "public"."clusters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_runs_on_device_id_devices_id_fk" FOREIGN KEY ("runs_on_device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_runs_on_cluster_id_clusters_id_fk" FOREIGN KEY ("runs_on_cluster_id") REFERENCES "public"."clusters"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_current_node_id_devices_id_fk" FOREIGN KEY ("current_node_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;
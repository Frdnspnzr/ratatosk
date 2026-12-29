CREATE TYPE "public"."metric" AS ENUM('cpu', 'memory', 'disk');--> statement-breakpoint
CREATE TYPE "public"."source_kind" AS ENUM('proxmox', 'adguard');--> statement-breakpoint
CREATE TYPE "public"."source_object_kind" AS ENUM('cluster', 'node', 'vm', 'container', 'lease');--> statement-breakpoint
CREATE TABLE "metric_hours" (
	"workspace_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"metric" "metric" NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"min" real NOT NULL,
	"avg" real NOT NULL,
	"max" real NOT NULL,
	"samples" integer NOT NULL,
	CONSTRAINT "metric_hours_device_id_metric_at_pk" PRIMARY KEY("device_id","metric","at")
);
--> statement-breakpoint
CREATE TABLE "metric_samples" (
	"workspace_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"metric" "metric" NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"value" real NOT NULL,
	CONSTRAINT "metric_samples_device_id_metric_at_pk" PRIMARY KEY("device_id","metric","at")
);
--> statement-breakpoint
CREATE TABLE "metric_settings" (
	"workspace_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"metric" "metric" NOT NULL,
	"source_object_id" uuid,
	"warn_at" integer,
	"down_at" integer,
	CONSTRAINT "metric_settings_device_id_metric_pk" PRIMARY KEY("device_id","metric")
);
--> statement-breakpoint
CREATE TABLE "source_objects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"kind" "source_object_kind" NOT NULL,
	"name" text NOT NULL,
	"state" text,
	"data" jsonb NOT NULL,
	"device_id" uuid,
	"cluster_id" uuid,
	"ignored" boolean DEFAULT false NOT NULL,
	"gone_at" timestamp with time zone,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" "source_kind" NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"username" text NOT NULL,
	"secret" text NOT NULL,
	"fingerprint" text,
	"warnings" text[] DEFAULT '{}' NOT NULL,
	"error" text DEFAULT '' NOT NULL,
	"last_success_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "metric_hours" ADD CONSTRAINT "metric_hours_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metric_hours" ADD CONSTRAINT "metric_hours_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metric_samples" ADD CONSTRAINT "metric_samples_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metric_samples" ADD CONSTRAINT "metric_samples_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metric_settings" ADD CONSTRAINT "metric_settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metric_settings" ADD CONSTRAINT "metric_settings_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metric_settings" ADD CONSTRAINT "metric_settings_source_object_id_source_objects_id_fk" FOREIGN KEY ("source_object_id") REFERENCES "public"."source_objects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_objects" ADD CONSTRAINT "source_objects_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_objects" ADD CONSTRAINT "source_objects_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_objects" ADD CONSTRAINT "source_objects_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_objects" ADD CONSTRAINT "source_objects_cluster_id_clusters_id_fk" FOREIGN KEY ("cluster_id") REFERENCES "public"."clusters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "metric_hours_at_index" ON "metric_hours" USING btree ("at");--> statement-breakpoint
CREATE INDEX "metric_samples_at_index" ON "metric_samples" USING btree ("at");--> statement-breakpoint
CREATE UNIQUE INDEX "source_objects_source_id_external_id_index" ON "source_objects" USING btree ("source_id","external_id");--> statement-breakpoint
CREATE INDEX "source_objects_workspace_id_index" ON "source_objects" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "source_objects_device_id_index" ON "source_objects" USING btree ("device_id");--> statement-breakpoint
CREATE INDEX "sources_workspace_id_index" ON "sources" USING btree ("workspace_id");
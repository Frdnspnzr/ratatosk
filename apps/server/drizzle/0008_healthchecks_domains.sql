ALTER TYPE "public"."source_kind" ADD VALUE 'healthchecks';--> statement-breakpoint
ALTER TYPE "public"."source_object_kind" ADD VALUE 'healthcheck';--> statement-breakpoint
CREATE TABLE "domains" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"service_id" uuid,
	"device_id" uuid,
	"addresses" text[] DEFAULT '{}' NOT NULL,
	"cname" text DEFAULT '' NOT NULL,
	"resolver" text,
	"notes" text DEFAULT '' NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"found" jsonb,
	"error" text DEFAULT '' NOT NULL,
	"looked_up_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "domains_one_expectation" CHECK (num_nonnulls("domains"."service_id", "domains"."device_id") + (cardinality("domains"."addresses") > 0)::int + ("domains"."cname" <> '')::int = 1)
);
--> statement-breakpoint
CREATE TABLE "heartbeats" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"last_ping_at" timestamp with time zone,
	"error" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "source_objects" ADD COLUMN "service_id" uuid;--> statement-breakpoint
ALTER TABLE "domains" ADD CONSTRAINT "domains_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domains" ADD CONSTRAINT "domains_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domains" ADD CONSTRAINT "domains_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "heartbeats" ADD CONSTRAINT "heartbeats_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "domains_workspace_id_index" ON "domains" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "domains_name" ON "domains" USING btree ("workspace_id","name",coalesce("resolver", ''));--> statement-breakpoint
ALTER TABLE "source_objects" ADD CONSTRAINT "source_objects_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE set null ON UPDATE no action;
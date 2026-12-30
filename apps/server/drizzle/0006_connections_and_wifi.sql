CREATE TYPE "public"."connection_kind" AS ENUM('cable', 'wireless');--> statement-breakpoint
CREATE TYPE "public"."connection_point_kind" AS ENUM('wall_socket', 'patch_panel', 'provider_line');--> statement-breakpoint
CREATE TABLE "connection_points" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "connection_point_kind" NOT NULL,
	"location_id" uuid,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" "connection_kind" NOT NULL,
	"a_device_id" uuid,
	"a_point_id" uuid,
	"b_device_id" uuid,
	"b_point_id" uuid,
	"label" text DEFAULT '' NOT NULL,
	"cable_type" text DEFAULT '' NOT NULL,
	"length_cm" integer,
	"color" text DEFAULT '' NOT NULL,
	"hardware_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connections_end_a" CHECK (num_nonnulls("connections"."a_device_id", "connections"."a_point_id") = 1),
	CONSTRAINT "connections_end_b" CHECK (num_nonnulls("connections"."b_device_id", "connections"."b_point_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "wifi_access_points" (
	"workspace_id" uuid NOT NULL,
	"wifi_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	CONSTRAINT "wifi_access_points_wifi_id_device_id_pk" PRIMARY KEY("wifi_id","device_id")
);
--> statement-breakpoint
CREATE TABLE "wifis" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"ssid" text NOT NULL,
	"network_id" uuid NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "interfaces" ADD COLUMN "wifi_id" uuid;--> statement-breakpoint
ALTER TABLE "connection_points" ADD CONSTRAINT "connection_points_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_points" ADD CONSTRAINT "connection_points_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_a_device_id_devices_id_fk" FOREIGN KEY ("a_device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_a_point_id_connection_points_id_fk" FOREIGN KEY ("a_point_id") REFERENCES "public"."connection_points"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_b_device_id_devices_id_fk" FOREIGN KEY ("b_device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_b_point_id_connection_points_id_fk" FOREIGN KEY ("b_point_id") REFERENCES "public"."connection_points"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_hardware_id_hardware_id_fk" FOREIGN KEY ("hardware_id") REFERENCES "public"."hardware"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wifi_access_points" ADD CONSTRAINT "wifi_access_points_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wifi_access_points" ADD CONSTRAINT "wifi_access_points_wifi_id_wifis_id_fk" FOREIGN KEY ("wifi_id") REFERENCES "public"."wifis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wifi_access_points" ADD CONSTRAINT "wifi_access_points_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wifis" ADD CONSTRAINT "wifis_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wifis" ADD CONSTRAINT "wifis_network_id_networks_id_fk" FOREIGN KEY ("network_id") REFERENCES "public"."networks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connection_points_workspace_id_index" ON "connection_points" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "connections_workspace_id_index" ON "connections" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "wifi_access_points_workspace_id_index" ON "wifi_access_points" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "wifis_workspace_id_index" ON "wifis" USING btree ("workspace_id");--> statement-breakpoint
ALTER TABLE "interfaces" ADD CONSTRAINT "interfaces_wifi_id_wifis_id_fk" FOREIGN KEY ("wifi_id") REFERENCES "public"."wifis"("id") ON DELETE no action ON UPDATE no action;
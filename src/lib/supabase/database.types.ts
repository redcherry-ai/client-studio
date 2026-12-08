
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "activity_events": {
                  Row: {
                    "actor_id": string | null,"client_visible": boolean,"created_at": string,"entity_id": string | null,"entity_type": string,"event_type": string,"id": number,"metadata": NonNullable<Json>,"organisation_id": string | null,"project_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"client_visible"?: boolean,"created_at"?: string,"entity_id"?: string | null,"entity_type": string,"event_type": string,"id"?: never,"metadata"?: NonNullable<Json>,"organisation_id"?: string | null,"project_id"?: string | null
                  }
                  Update: {
                    "actor_id"?: string | null,"client_visible"?: boolean,"created_at"?: string,"entity_id"?: string | null,"entity_type"?: string,"event_type"?: string,"id"?: never,"metadata"?: NonNullable<Json>,"organisation_id"?: string | null,"project_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "activity_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "activity_events_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: false
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "activity_events_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"admin_action_reads": {
                  Row: {
                    "admin_id": string,"item_key": string,"seen_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "admin_id"?: string,"item_key": string,"seen_at"?: string
                  }
                  Update: {
                    "admin_id"?: string,"item_key"?: string,"seen_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "admin_action_reads_admin_id_fkey"
      columns: ["admin_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"app_settings": {
                  Row: {
                    "id": boolean,"max_upload_bytes": number,"storage_allowance_bytes": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"max_upload_bytes"?: number,"storage_allowance_bytes"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"max_upload_bytes"?: number,"storage_allowance_bytes"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "app_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"approval_checklist_category_defaults": {
                  Row: {
                    "audience": string,"category_id": string,"template_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "audience": string,"category_id": string,"template_id": string
                  }
                  Update: {
                    "audience"?: string,"category_id"?: string,"template_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "approval_checklist_category_defaults_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "project_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "approval_checklist_category_defaults_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "approval_checklist_templates"
      referencedColumns: ["id"]
    }
                  ]
                },"approval_checklist_items": {
                  Row: {
                    "allow_na": boolean,"id": string,"label": string,"na_reason_required": boolean,"notes": string | null,"required": boolean,"sort_order": number,"template_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "allow_na"?: boolean,"id"?: string,"label": string,"na_reason_required"?: boolean,"notes"?: string | null,"required"?: boolean,"sort_order"?: number,"template_id": string
                  }
                  Update: {
                    "allow_na"?: boolean,"id"?: string,"label"?: string,"na_reason_required"?: boolean,"notes"?: string | null,"required"?: boolean,"sort_order"?: number,"template_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "approval_checklist_items_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "approval_checklist_templates"
      referencedColumns: ["id"]
    }
                  ]
                },"approval_checklist_responses": {
                  Row: {
                    "approval_id": string,"checklist_version_id": string,"created_at": string,"organisation_id": string,"responses": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "approval_id": string,"checklist_version_id": string,"created_at"?: string,"organisation_id": string,"responses": NonNullable<Json>
                  }
                  Update: {
                    "approval_id"?: string,"checklist_version_id"?: string,"created_at"?: string,"organisation_id"?: string,"responses"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "approval_checklist_responses_approval_id_organisation_id_fkey"
      columns: ["approval_id","organisation_id"]
isOneToOne: false
      referencedRelation: "artwork_approvals"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "approval_checklist_responses_checklist_version_id_fkey"
      columns: ["checklist_version_id"]
isOneToOne: false
      referencedRelation: "approval_checklist_versions"
      referencedColumns: ["id"]
    }
                  ]
                },"approval_checklist_templates": {
                  Row: {
                    "audience": string,"created_at": string,"created_by": string | null,"current_version_id": string | null,"description": string | null,"id": string,"name": string,"status": Database["public"]['Enums']["brief_template_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "audience": string,"created_at"?: string,"created_by"?: string | null,"current_version_id"?: string | null,"description"?: string | null,"id"?: string,"name": string,"status"?: Database["public"]['Enums']["brief_template_status"],"updated_at"?: string
                  }
                  Update: {
                    "audience"?: string,"created_at"?: string,"created_by"?: string | null,"current_version_id"?: string | null,"description"?: string | null,"id"?: string,"name"?: string,"status"?: Database["public"]['Enums']["brief_template_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "approval_checklist_current_fk"
      columns: ["current_version_id"]
isOneToOne: false
      referencedRelation: "approval_checklist_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "approval_checklist_templates_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"approval_checklist_versions": {
                  Row: {
                    "audience": string,"id": string,"items": NonNullable<Json>,"name": string,"published_at": string,"published_by": string | null,"template_id": string,"version_number": number
                  }
                  ComputedFields: never
                  Insert: {
                    "audience": string,"id"?: string,"items": NonNullable<Json>,"name": string,"published_at"?: string,"published_by"?: string | null,"template_id": string,"version_number": number
                  }
                  Update: {
                    "audience"?: string,"id"?: string,"items"?: NonNullable<Json>,"name"?: string,"published_at"?: string,"published_by"?: string | null,"template_id"?: string,"version_number"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "approval_checklist_versions_published_by_fkey"
      columns: ["published_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "approval_checklist_versions_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "approval_checklist_templates"
      referencedColumns: ["id"]
    }
                  ]
                },"approval_declarations": {
                  Row: {
                    "body": string,"created_at": string,"is_current": boolean,"kind": string,"version": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"is_current"?: boolean,"kind": string,"version": string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"is_current"?: boolean,"kind"?: string,"version"?: string
                  }
                  Relationships: [
                    
                  ]
                },"artwork_approval_files": {
                  Row: {
                    "approval_id": string,"file_id": string,"organisation_id": string,"original_filename": string,"sha256": string | null,"size_bytes": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "approval_id": string,"file_id": string,"organisation_id": string,"original_filename": string,"sha256"?: string | null,"size_bytes"?: number | null
                  }
                  Update: {
                    "approval_id"?: string,"file_id"?: string,"organisation_id"?: string,"original_filename"?: string,"sha256"?: string | null,"size_bytes"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "artwork_approval_files_approval_id_organisation_id_fkey"
      columns: ["approval_id","organisation_id"]
isOneToOne: false
      referencedRelation: "artwork_approvals"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_approval_files_file_id_organisation_id_fkey"
      columns: ["file_id","organisation_id"]
isOneToOne: false
      referencedRelation: "project_files"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"artwork_approval_permissions": {
                  Row: {
                    "granted_at": string,"granted_by": string,"id": string,"organisation_id": string,"project_id": string | null,"proof_package_id": string | null,"revoke_reason": string | null,"revoked_at": string | null,"revoked_by": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "granted_at"?: string,"granted_by"?: string,"id"?: string,"organisation_id": string,"project_id"?: string | null,"proof_package_id"?: string | null,"revoke_reason"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"user_id": string
                  }
                  Update: {
                    "granted_at"?: string,"granted_by"?: string,"id"?: string,"organisation_id"?: string,"project_id"?: string | null,"proof_package_id"?: string | null,"revoke_reason"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "approval_permissions_package_fk"
      columns: ["proof_package_id","project_id"]
isOneToOne: false
      referencedRelation: "proof_packages"
      referencedColumns: ["id","project_id"]
    },{
      foreignKeyName: "artwork_approval_permissions_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artwork_approval_permissions_organisation_id_user_id_fkey"
      columns: ["organisation_id","user_id"]
isOneToOne: false
      referencedRelation: "organisation_memberships"
      referencedColumns: ["organisation_id","user_id"]
    },{
      foreignKeyName: "artwork_approval_permissions_project_id_organisation_id_fkey"
      columns: ["project_id","organisation_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_approval_permissions_revoked_by_fkey"
      columns: ["revoked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artwork_approval_permissions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"artwork_approvals": {
                  Row: {
                    "approval_type": Database["public"]['Enums']["approval_type"],"approved_at": string,"approver_id": string | null,"approver_role": string,"artwork_filename": string,"artwork_sha256": string | null,"artwork_version_id": string,"channel": Database["public"]['Enums']["approval_channel"],"client_contact_name": string | null,"client_contact_user_id": string | null,"confirmation": NonNullable<Json>,"declaration_text": string,"declaration_version": string,"evidence_file_id": string | null,"evidence_notes": string | null,"id": string,"idempotency_key": string,"organisation_id": string,"permission_id": string | null,"project_id": string,"project_title": string,"proof_package_id": string,"received_at": string | null,"recorded_by": string | null,"version_number": number,"website_deployment_ref": string | null,"website_preview_url": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "approval_type": Database["public"]['Enums']["approval_type"],"approved_at"?: string,"approver_id"?: string | null,"approver_role": string,"artwork_filename": string,"artwork_sha256"?: string | null,"artwork_version_id": string,"channel"?: Database["public"]['Enums']["approval_channel"],"client_contact_name"?: string | null,"client_contact_user_id"?: string | null,"confirmation"?: NonNullable<Json>,"declaration_text": string,"declaration_version": string,"evidence_file_id"?: string | null,"evidence_notes"?: string | null,"id"?: string,"idempotency_key": string,"organisation_id": string,"permission_id"?: string | null,"project_id": string,"project_title": string,"proof_package_id": string,"received_at"?: string | null,"recorded_by"?: string | null,"version_number": number,"website_deployment_ref"?: string | null,"website_preview_url"?: string | null
                  }
                  Update: {
                    "approval_type"?: Database["public"]['Enums']["approval_type"],"approved_at"?: string,"approver_id"?: string | null,"approver_role"?: string,"artwork_filename"?: string,"artwork_sha256"?: string | null,"artwork_version_id"?: string,"channel"?: Database["public"]['Enums']["approval_channel"],"client_contact_name"?: string | null,"client_contact_user_id"?: string | null,"confirmation"?: NonNullable<Json>,"declaration_text"?: string,"declaration_version"?: string,"evidence_file_id"?: string | null,"evidence_notes"?: string | null,"id"?: string,"idempotency_key"?: string,"organisation_id"?: string,"permission_id"?: string | null,"project_id"?: string,"project_title"?: string,"proof_package_id"?: string,"received_at"?: string | null,"recorded_by"?: string | null,"version_number"?: number,"website_deployment_ref"?: string | null,"website_preview_url"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "artwork_approvals_approver_id_fkey"
      columns: ["approver_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artwork_approvals_artwork_version_id_organisation_id_fkey"
      columns: ["artwork_version_id","organisation_id"]
isOneToOne: false
      referencedRelation: "artwork_versions"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_approvals_artwork_version_id_project_id_fkey"
      columns: ["artwork_version_id","project_id"]
isOneToOne: false
      referencedRelation: "artwork_versions"
      referencedColumns: ["id","project_id"]
    },{
      foreignKeyName: "artwork_approvals_client_contact_user_id_fkey"
      columns: ["client_contact_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artwork_approvals_declaration_version_fkey"
      columns: ["declaration_version"]
isOneToOne: false
      referencedRelation: "approval_declarations"
      referencedColumns: ["version"]
    },{
      foreignKeyName: "artwork_approvals_evidence_file_fk"
      columns: ["evidence_file_id","organisation_id"]
isOneToOne: false
      referencedRelation: "project_files"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_approvals_package_fk"
      columns: ["proof_package_id","organisation_id"]
isOneToOne: false
      referencedRelation: "proof_packages"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_approvals_permission_id_fkey"
      columns: ["permission_id"]
isOneToOne: false
      referencedRelation: "artwork_approval_permissions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artwork_approvals_project_id_organisation_id_fkey"
      columns: ["project_id","organisation_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_approvals_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"artwork_feedback": {
                  Row: {
                    "artwork_version_id": string,"attachment_file_id": string | null,"author_id": string,"body": string | null,"created_at": string,"id": string,"idempotency_key": string,"kind": Database["public"]['Enums']["feedback_kind"],"organisation_id": string,"project_id": string,"proof_package_id": string,"status": Database["public"]['Enums']["feedback_status"],"status_changed_at": string | null,"status_changed_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "artwork_version_id": string,"attachment_file_id"?: string | null,"author_id"?: string,"body"?: string | null,"created_at"?: string,"id"?: string,"idempotency_key": string,"kind": Database["public"]['Enums']["feedback_kind"],"organisation_id": string,"project_id": string,"proof_package_id": string,"status"?: Database["public"]['Enums']["feedback_status"],"status_changed_at"?: string | null,"status_changed_by"?: string | null
                  }
                  Update: {
                    "artwork_version_id"?: string,"attachment_file_id"?: string | null,"author_id"?: string,"body"?: string | null,"created_at"?: string,"id"?: string,"idempotency_key"?: string,"kind"?: Database["public"]['Enums']["feedback_kind"],"organisation_id"?: string,"project_id"?: string,"proof_package_id"?: string,"status"?: Database["public"]['Enums']["feedback_status"],"status_changed_at"?: string | null,"status_changed_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "artwork_feedback_artwork_version_id_organisation_id_fkey"
      columns: ["artwork_version_id","organisation_id"]
isOneToOne: false
      referencedRelation: "artwork_versions"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_feedback_artwork_version_id_project_id_fkey"
      columns: ["artwork_version_id","project_id"]
isOneToOne: false
      referencedRelation: "artwork_versions"
      referencedColumns: ["id","project_id"]
    },{
      foreignKeyName: "artwork_feedback_attachment_file_id_organisation_id_fkey"
      columns: ["attachment_file_id","organisation_id"]
isOneToOne: false
      referencedRelation: "project_files"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_feedback_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artwork_feedback_package_fk"
      columns: ["proof_package_id","organisation_id"]
isOneToOne: false
      referencedRelation: "proof_packages"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_feedback_project_id_organisation_id_fkey"
      columns: ["project_id","organisation_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_feedback_status_changed_by_fkey"
      columns: ["status_changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"artwork_feedback_amendments": {
                  Row: {
                    "body": string,"created_at": string,"created_by": string | null,"feedback_id": string,"id": string,"organisation_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"created_by"?: string | null,"feedback_id": string,"id"?: string,"organisation_id": string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"created_by"?: string | null,"feedback_id"?: string,"id"?: string,"organisation_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "artwork_feedback_amendments_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artwork_feedback_amendments_feedback_id_organisation_id_fkey"
      columns: ["feedback_id","organisation_id"]
isOneToOne: false
      referencedRelation: "artwork_feedback"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"artwork_feedback_files": {
                  Row: {
                    "feedback_id": string,"feedback_item_id": string | null,"file_id": string,"kind": Database["public"]['Enums']["feedback_file_kind"],"organisation_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "feedback_id": string,"feedback_item_id"?: string | null,"file_id": string,"kind": Database["public"]['Enums']["feedback_file_kind"],"organisation_id": string
                  }
                  Update: {
                    "feedback_id"?: string,"feedback_item_id"?: string | null,"file_id"?: string,"kind"?: Database["public"]['Enums']["feedback_file_kind"],"organisation_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "artwork_feedback_files_feedback_id_organisation_id_fkey"
      columns: ["feedback_id","organisation_id"]
isOneToOne: false
      referencedRelation: "artwork_feedback"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_feedback_files_file_id_organisation_id_fkey"
      columns: ["file_id","organisation_id"]
isOneToOne: false
      referencedRelation: "project_files"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_feedback_files_item_fk"
      columns: ["feedback_item_id","organisation_id"]
isOneToOne: false
      referencedRelation: "artwork_feedback_items"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"artwork_feedback_items": {
                  Row: {
                    "created_at": string,"description": string,"feedback_id": string,"id": string,"is_general": boolean,"organisation_id": string,"page_url": string | null,"sort_order": number,"status": Database["public"]['Enums']["feedback_status"],"status_changed_at": string | null,"status_changed_by": string | null,"website_page_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description": string,"feedback_id": string,"id"?: string,"is_general"?: boolean,"organisation_id": string,"page_url"?: string | null,"sort_order"?: number,"status"?: Database["public"]['Enums']["feedback_status"],"status_changed_at"?: string | null,"status_changed_by"?: string | null,"website_page_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"feedback_id"?: string,"id"?: string,"is_general"?: boolean,"organisation_id"?: string,"page_url"?: string | null,"sort_order"?: number,"status"?: Database["public"]['Enums']["feedback_status"],"status_changed_at"?: string | null,"status_changed_by"?: string | null,"website_page_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "artwork_feedback_items_feedback_id_organisation_id_fkey"
      columns: ["feedback_id","organisation_id"]
isOneToOne: false
      referencedRelation: "artwork_feedback"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_feedback_items_status_changed_by_fkey"
      columns: ["status_changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artwork_feedback_items_website_page_id_organisation_id_fkey"
      columns: ["website_page_id","organisation_id"]
isOneToOne: false
      referencedRelation: "website_pages"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"artwork_version_files": {
                  Row: {
                    "added_at": string,"added_by": string | null,"artwork_version_id": string,"file_id": string,"file_role": string,"organisation_id": string,"original_filename": string | null,"sha256": string | null,"size_bytes": number | null,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "added_at"?: string,"added_by"?: string | null,"artwork_version_id": string,"file_id": string,"file_role"?: string,"organisation_id": string,"original_filename"?: string | null,"sha256"?: string | null,"size_bytes"?: number | null,"sort_order"?: number
                  }
                  Update: {
                    "added_at"?: string,"added_by"?: string | null,"artwork_version_id"?: string,"file_id"?: string,"file_role"?: string,"organisation_id"?: string,"original_filename"?: string | null,"sha256"?: string | null,"size_bytes"?: number | null,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "artwork_version_files_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artwork_version_files_artwork_version_id_organisation_id_fkey"
      columns: ["artwork_version_id","organisation_id"]
isOneToOne: false
      referencedRelation: "artwork_versions"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_version_files_file_id_organisation_id_fkey"
      columns: ["file_id","organisation_id"]
isOneToOne: false
      referencedRelation: "project_files"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"artwork_versions": {
                  Row: {
                    "change_summary": string | null,"client_checklist_version_id": string | null,"created_at": string,"created_by": string,"deployment_ref": string | null,"file_id": string | null,"id": string,"internal_checklist_version_id": string | null,"notes": string | null,"organisation_id": string,"preview_url": string | null,"project_id": string,"proof_package_id": string,"publish_key": string | null,"published_at": string | null,"published_by": string | null,"requested_review_date": string | null,"review_status": Database["public"]['Enums']["version_review_status"],"source_revision": string | null,"status": Database["public"]['Enums']["artwork_version_status"],"superseded_at": string | null,"version_number": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "change_summary"?: string | null,"client_checklist_version_id"?: string | null,"created_at"?: string,"created_by"?: string,"deployment_ref"?: string | null,"file_id"?: string | null,"id"?: string,"internal_checklist_version_id"?: string | null,"notes"?: string | null,"organisation_id": string,"preview_url"?: string | null,"project_id": string,"proof_package_id": string,"publish_key"?: string | null,"published_at"?: string | null,"published_by"?: string | null,"requested_review_date"?: string | null,"review_status"?: Database["public"]['Enums']["version_review_status"],"source_revision"?: string | null,"status"?: Database["public"]['Enums']["artwork_version_status"],"superseded_at"?: string | null,"version_number"?: number | null
                  }
                  Update: {
                    "change_summary"?: string | null,"client_checklist_version_id"?: string | null,"created_at"?: string,"created_by"?: string,"deployment_ref"?: string | null,"file_id"?: string | null,"id"?: string,"internal_checklist_version_id"?: string | null,"notes"?: string | null,"organisation_id"?: string,"preview_url"?: string | null,"project_id"?: string,"proof_package_id"?: string,"publish_key"?: string | null,"published_at"?: string | null,"published_by"?: string | null,"requested_review_date"?: string | null,"review_status"?: Database["public"]['Enums']["version_review_status"],"source_revision"?: string | null,"status"?: Database["public"]['Enums']["artwork_version_status"],"superseded_at"?: string | null,"version_number"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "artwork_versions_client_checklist_version_id_fkey"
      columns: ["client_checklist_version_id"]
isOneToOne: false
      referencedRelation: "approval_checklist_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artwork_versions_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artwork_versions_file_id_organisation_id_fkey"
      columns: ["file_id","organisation_id"]
isOneToOne: false
      referencedRelation: "project_files"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_versions_internal_checklist_version_id_fkey"
      columns: ["internal_checklist_version_id"]
isOneToOne: false
      referencedRelation: "approval_checklist_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "artwork_versions_package_org_fk"
      columns: ["proof_package_id","organisation_id"]
isOneToOne: false
      referencedRelation: "proof_packages"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_versions_package_project_fk"
      columns: ["proof_package_id","project_id"]
isOneToOne: false
      referencedRelation: "proof_packages"
      referencedColumns: ["id","project_id"]
    },{
      foreignKeyName: "artwork_versions_project_id_organisation_id_fkey"
      columns: ["project_id","organisation_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "artwork_versions_published_by_fkey"
      columns: ["published_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"brand_asset_versions": {
                  Row: {
                    "asset_id": string,"created_at": string,"created_by": string | null,"file_id": string,"id": string,"note": string | null,"organisation_id": string,"version_number": number
                  }
                  ComputedFields: never
                  Insert: {
                    "asset_id": string,"created_at"?: string,"created_by"?: string | null,"file_id": string,"id"?: string,"note"?: string | null,"organisation_id": string,"version_number": number
                  }
                  Update: {
                    "asset_id"?: string,"created_at"?: string,"created_by"?: string | null,"file_id"?: string,"id"?: string,"note"?: string | null,"organisation_id"?: string,"version_number"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "brand_asset_versions_asset_id_organisation_id_fkey"
      columns: ["asset_id","organisation_id"]
isOneToOne: false
      referencedRelation: "brand_assets"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "brand_asset_versions_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brand_asset_versions_file_id_organisation_id_fkey"
      columns: ["file_id","organisation_id"]
isOneToOne: false
      referencedRelation: "project_files"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"brand_assets": {
                  Row: {
                    "brand_profile_id": string,"created_at": string,"created_by": string | null,"current_version_id": string | null,"description": string | null,"id": string,"organisation_id": string,"section": Database["public"]['Enums']["brand_asset_section"],"source_project_id": string | null,"status": Database["public"]['Enums']["brand_asset_status"],"title": string,"updated_at": string,"usage": string | null,"variant": string | null,"verified_at": string | null,"verified_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_profile_id": string,"created_at"?: string,"created_by"?: string | null,"current_version_id"?: string | null,"description"?: string | null,"id"?: string,"organisation_id": string,"section": Database["public"]['Enums']["brand_asset_section"],"source_project_id"?: string | null,"status"?: Database["public"]['Enums']["brand_asset_status"],"title": string,"updated_at"?: string,"usage"?: string | null,"variant"?: string | null,"verified_at"?: string | null,"verified_by"?: string | null
                  }
                  Update: {
                    "brand_profile_id"?: string,"created_at"?: string,"created_by"?: string | null,"current_version_id"?: string | null,"description"?: string | null,"id"?: string,"organisation_id"?: string,"section"?: Database["public"]['Enums']["brand_asset_section"],"source_project_id"?: string | null,"status"?: Database["public"]['Enums']["brand_asset_status"],"title"?: string,"updated_at"?: string,"usage"?: string | null,"variant"?: string | null,"verified_at"?: string | null,"verified_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "brand_assets_brand_profile_id_organisation_id_fkey"
      columns: ["brand_profile_id","organisation_id"]
isOneToOne: false
      referencedRelation: "brand_profiles"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "brand_assets_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brand_assets_current_version_fk"
      columns: ["current_version_id","organisation_id"]
isOneToOne: false
      referencedRelation: "brand_asset_versions"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "brand_assets_source_project_id_fkey"
      columns: ["source_project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brand_assets_verified_by_fkey"
      columns: ["verified_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"brand_colours": {
                  Row: {
                    "brand_profile_id": string,"cmyk": string | null,"created_at": string,"hex": string,"id": string,"name": string,"organisation_id": string,"pantone": string | null,"rgb": string | null,"role": string,"sort_order": number,"usage_notes": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_profile_id": string,"cmyk"?: string | null,"created_at"?: string,"hex": string,"id"?: string,"name": string,"organisation_id": string,"pantone"?: string | null,"rgb"?: string | null,"role"?: string,"sort_order"?: number,"usage_notes"?: string | null
                  }
                  Update: {
                    "brand_profile_id"?: string,"cmyk"?: string | null,"created_at"?: string,"hex"?: string,"id"?: string,"name"?: string,"organisation_id"?: string,"pantone"?: string | null,"rgb"?: string | null,"role"?: string,"sort_order"?: number,"usage_notes"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "brand_colours_brand_profile_id_organisation_id_fkey"
      columns: ["brand_profile_id","organisation_id"]
isOneToOne: false
      referencedRelation: "brand_profiles"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"brand_messaging": {
                  Row: {
                    "body": string,"brand_profile_id": string,"created_at": string,"id": string,"kind": Database["public"]['Enums']["brand_message_kind"],"organisation_id": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"brand_profile_id": string,"created_at"?: string,"id"?: string,"kind": Database["public"]['Enums']["brand_message_kind"],"organisation_id": string,"sort_order"?: number
                  }
                  Update: {
                    "body"?: string,"brand_profile_id"?: string,"created_at"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["brand_message_kind"],"organisation_id"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "brand_messaging_brand_profile_id_organisation_id_fkey"
      columns: ["brand_profile_id","organisation_id"]
isOneToOne: false
      referencedRelation: "brand_profiles"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"brand_profile_members": {
                  Row: {
                    "added_by": string | null,"brand_profile_id": string,"created_at": string,"organisation_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"brand_profile_id": string,"created_at"?: string,"organisation_id": string,"user_id": string
                  }
                  Update: {
                    "added_by"?: string | null,"brand_profile_id"?: string,"created_at"?: string,"organisation_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "brand_profile_members_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brand_profile_members_brand_profile_id_organisation_id_fkey"
      columns: ["brand_profile_id","organisation_id"]
isOneToOne: false
      referencedRelation: "brand_profiles"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "brand_profile_members_organisation_id_user_id_fkey"
      columns: ["organisation_id","user_id"]
isOneToOne: false
      referencedRelation: "organisation_memberships"
      referencedColumns: ["organisation_id","user_id"]
    },{
      foreignKeyName: "brand_profile_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"brand_profiles": {
                  Row: {
                    "archived_at": string | null,"clients_can_edit": boolean,"created_at": string,"created_by": string | null,"description": string | null,"id": string,"is_default": boolean,"name": string,"organisation_id": string,"restricted": boolean,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"clients_can_edit"?: boolean,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"is_default"?: boolean,"name": string,"organisation_id": string,"restricted"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"clients_can_edit"?: boolean,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"is_default"?: boolean,"name"?: string,"organisation_id"?: string,"restricted"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "brand_profiles_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brand_profiles_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: false
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    }
                  ]
                },"brand_typography": {
                  Row: {
                    "brand_profile_id": string,"created_at": string,"family": string,"id": string,"organisation_id": string,"role": string,"sort_order": number,"source_url": string | null,"usage_notes": string | null,"weights": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_profile_id": string,"created_at"?: string,"family": string,"id"?: string,"organisation_id": string,"role"?: string,"sort_order"?: number,"source_url"?: string | null,"usage_notes"?: string | null,"weights"?: string | null
                  }
                  Update: {
                    "brand_profile_id"?: string,"created_at"?: string,"family"?: string,"id"?: string,"organisation_id"?: string,"role"?: string,"sort_order"?: number,"source_url"?: string | null,"usage_notes"?: string | null,"weights"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "brand_typography_brand_profile_id_organisation_id_fkey"
      columns: ["brand_profile_id","organisation_id"]
isOneToOne: false
      referencedRelation: "brand_profiles"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"brief_template_categories": {
                  Row: {
                    "category_id": string,"template_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id": string,"template_id": string
                  }
                  Update: {
                    "category_id"?: string,"template_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "brief_template_categories_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "project_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brief_template_categories_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "brief_templates"
      referencedColumns: ["id"]
    }
                  ]
                },"brief_template_fields": {
                  Row: {
                    "help_text": string | null,"id": string,"key": string,"label": string,"options": NonNullable<Json>,"required": boolean,"sort_order": number,"template_id": string,"type": Database["public"]['Enums']["brief_field_type"],"visual_optional": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "help_text"?: string | null,"id"?: string,"key": string,"label": string,"options"?: NonNullable<Json>,"required"?: boolean,"sort_order"?: number,"template_id": string,"type": Database["public"]['Enums']["brief_field_type"],"visual_optional"?: boolean
                  }
                  Update: {
                    "help_text"?: string | null,"id"?: string,"key"?: string,"label"?: string,"options"?: NonNullable<Json>,"required"?: boolean,"sort_order"?: number,"template_id"?: string,"type"?: Database["public"]['Enums']["brief_field_type"],"visual_optional"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "brief_template_fields_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "brief_templates"
      referencedColumns: ["id"]
    }
                  ]
                },"brief_template_versions": {
                  Row: {
                    "fields": NonNullable<Json>,"id": string,"name": string,"published_at": string,"published_by": string | null,"template_id": string,"version_number": number
                  }
                  ComputedFields: never
                  Insert: {
                    "fields": NonNullable<Json>,"id"?: string,"name": string,"published_at"?: string,"published_by"?: string | null,"template_id": string,"version_number": number
                  }
                  Update: {
                    "fields"?: NonNullable<Json>,"id"?: string,"name"?: string,"published_at"?: string,"published_by"?: string | null,"template_id"?: string,"version_number"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "brief_template_versions_published_by_fkey"
      columns: ["published_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brief_template_versions_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "brief_templates"
      referencedColumns: ["id"]
    }
                  ]
                },"brief_templates": {
                  Row: {
                    "created_at": string,"created_by": string | null,"current_version_id": string | null,"description": string | null,"id": string,"is_fallback": boolean,"name": string,"status": Database["public"]['Enums']["brief_template_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"current_version_id"?: string | null,"description"?: string | null,"id"?: string,"is_fallback"?: boolean,"name": string,"status"?: Database["public"]['Enums']["brief_template_status"],"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"current_version_id"?: string | null,"description"?: string | null,"id"?: string,"is_fallback"?: boolean,"name"?: string,"status"?: Database["public"]['Enums']["brief_template_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "brief_templates_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "brief_templates_current_fk"
      columns: ["current_version_id"]
isOneToOne: false
      referencedRelation: "brief_template_versions"
      referencedColumns: ["id"]
    }
                  ]
                },"concept_response_items": {
                  Row: {
                    "changes": string | null,"concept_id": string,"dislikes": string | null,"likes": string | null,"organisation_id": string,"preferred": boolean,"rank": number | null,"response_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changes"?: string | null,"concept_id": string,"dislikes"?: string | null,"likes"?: string | null,"organisation_id": string,"preferred"?: boolean,"rank"?: number | null,"response_id": string
                  }
                  Update: {
                    "changes"?: string | null,"concept_id"?: string,"dislikes"?: string | null,"likes"?: string | null,"organisation_id"?: string,"preferred"?: boolean,"rank"?: number | null,"response_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "concept_response_items_concept_id_organisation_id_fkey"
      columns: ["concept_id","organisation_id"]
isOneToOne: false
      referencedRelation: "design_concepts"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "concept_response_items_response_id_organisation_id_fkey"
      columns: ["response_id","organisation_id"]
isOneToOne: false
      referencedRelation: "concept_responses"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"concept_responses": {
                  Row: {
                    "combination_note": string | null,"created_at": string,"id": string,"idempotency_key": string,"kind": string,"none_suitable": boolean,"organisation_id": string,"project_id": string,"proof_package_id": string,"reason": string | null,"submitted_by": string,"supersedes_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "combination_note"?: string | null,"created_at"?: string,"id"?: string,"idempotency_key": string,"kind": string,"none_suitable"?: boolean,"organisation_id": string,"project_id": string,"proof_package_id": string,"reason"?: string | null,"submitted_by": string,"supersedes_id"?: string | null
                  }
                  Update: {
                    "combination_note"?: string | null,"created_at"?: string,"id"?: string,"idempotency_key"?: string,"kind"?: string,"none_suitable"?: boolean,"organisation_id"?: string,"project_id"?: string,"proof_package_id"?: string,"reason"?: string | null,"submitted_by"?: string,"supersedes_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "concept_responses_proof_package_id_organisation_id_fkey"
      columns: ["proof_package_id","organisation_id"]
isOneToOne: false
      referencedRelation: "proof_packages"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "concept_responses_submitted_by_fkey"
      columns: ["submitted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "concept_responses_supersedes_id_fkey"
      columns: ["supersedes_id"]
isOneToOne: false
      referencedRelation: "concept_responses"
      referencedColumns: ["id"]
    }
                  ]
                },"design_concept_files": {
                  Row: {
                    "concept_id": string,"file_id": string,"organisation_id": string,"original_filename": string | null,"sha256": string | null,"size_bytes": number | null,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "concept_id": string,"file_id": string,"organisation_id": string,"original_filename"?: string | null,"sha256"?: string | null,"size_bytes"?: number | null,"sort_order"?: number
                  }
                  Update: {
                    "concept_id"?: string,"file_id"?: string,"organisation_id"?: string,"original_filename"?: string | null,"sha256"?: string | null,"size_bytes"?: number | null,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "design_concept_files_concept_id_organisation_id_fkey"
      columns: ["concept_id","organisation_id"]
isOneToOne: false
      referencedRelation: "design_concepts"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "design_concept_files_file_id_organisation_id_fkey"
      columns: ["file_id","organisation_id"]
isOneToOne: false
      referencedRelation: "project_files"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"design_concepts": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string | null,"id": string,"label": string,"organisation_id": string,"project_id": string,"proof_package_id": string,"rationale": string | null,"reference_note": string | null,"sort_order": number,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"label": string,"organisation_id": string,"project_id": string,"proof_package_id": string,"rationale"?: string | null,"reference_note"?: string | null,"sort_order"?: number,"title": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"label"?: string,"organisation_id"?: string,"project_id"?: string,"proof_package_id"?: string,"rationale"?: string | null,"reference_note"?: string | null,"sort_order"?: number,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "design_concepts_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "design_concepts_project_id_organisation_id_fkey"
      columns: ["project_id","organisation_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "design_concepts_proof_package_id_organisation_id_fkey"
      columns: ["proof_package_id","organisation_id"]
isOneToOne: false
      referencedRelation: "proof_packages"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"feedback_item_diagnostics": {
                  Row: {
                    "browser": string | null,"created_at": string,"device_type": string | null,"feedback_item_id": string,"id": string,"organisation_id": string,"os": string | null,"recorded_by": string,"same_device": boolean | null,"sources": NonNullable<Json>,"steps": string | null,"supersedes_id": string | null,"viewport_height": number | null,"viewport_width": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "browser"?: string | null,"created_at"?: string,"device_type"?: string | null,"feedback_item_id": string,"id"?: string,"organisation_id": string,"os"?: string | null,"recorded_by": string,"same_device"?: boolean | null,"sources"?: NonNullable<Json>,"steps"?: string | null,"supersedes_id"?: string | null,"viewport_height"?: number | null,"viewport_width"?: number | null
                  }
                  Update: {
                    "browser"?: string | null,"created_at"?: string,"device_type"?: string | null,"feedback_item_id"?: string,"id"?: string,"organisation_id"?: string,"os"?: string | null,"recorded_by"?: string,"same_device"?: boolean | null,"sources"?: NonNullable<Json>,"steps"?: string | null,"supersedes_id"?: string | null,"viewport_height"?: number | null,"viewport_width"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "feedback_item_diagnostics_feedback_item_id_organisation_id_fkey"
      columns: ["feedback_item_id","organisation_id"]
isOneToOne: false
      referencedRelation: "artwork_feedback_items"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "feedback_item_diagnostics_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "feedback_item_diagnostics_supersedes_id_fkey"
      columns: ["supersedes_id"]
isOneToOne: false
      referencedRelation: "feedback_item_diagnostics"
      referencedColumns: ["id"]
    }
                  ]
                },"file_preview_pages": {
                  Row: {
                    "created_at": string,"file_id": string,"height": number | null,"object_path": string,"organisation_id": string,"page_number": number,"width": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"file_id": string,"height"?: number | null,"object_path": string,"organisation_id": string,"page_number": number,"width"?: number | null
                  }
                  Update: {
                    "created_at"?: string,"file_id"?: string,"height"?: number | null,"object_path"?: string,"organisation_id"?: string,"page_number"?: number,"width"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "file_preview_pages_file_id_fkey"
      columns: ["file_id"]
isOneToOne: false
      referencedRelation: "file_previews"
      referencedColumns: ["file_id"]
    },{
      foreignKeyName: "file_preview_pages_file_id_organisation_id_fkey"
      columns: ["file_id","organisation_id"]
isOneToOne: false
      referencedRelation: "project_files"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"file_previews": {
                  Row: {
                    "attempts": number,"claimed_at": string | null,"detail": string | null,"file_id": string,"organisation_id": string,"page_count": number | null,"pages_rendered": number,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"claimed_at"?: string | null,"detail"?: string | null,"file_id": string,"organisation_id": string,"page_count"?: number | null,"pages_rendered"?: number,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "attempts"?: number,"claimed_at"?: string | null,"detail"?: string | null,"file_id"?: string,"organisation_id"?: string,"page_count"?: number | null,"pages_rendered"?: number,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "file_previews_file_id_organisation_id_fkey"
      columns: ["file_id","organisation_id"]
isOneToOne: false
      referencedRelation: "project_files"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"internal_notes": {
                  Row: {
                    "author_id": string,"body": string,"created_at": string,"id": string,"organisation_id": string,"project_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string,"body": string,"created_at"?: string,"id"?: string,"organisation_id": string,"project_id"?: string | null
                  }
                  Update: {
                    "author_id"?: string,"body"?: string,"created_at"?: string,"id"?: string,"organisation_id"?: string,"project_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "internal_notes_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "internal_notes_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: false
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "internal_notes_project_id_organisation_id_fkey"
      columns: ["project_id","organisation_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"invitations": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"created_at": string,"email": string,"expires_at": string,"id": string,"invited_by": string,"last_sent_at": string | null,"organisation_id": string,"revoked_at": string | null,"revoked_by": string | null,"role": Database["public"]['Enums']["org_role"],"send_count": number
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"created_at"?: string,"email": string,"expires_at"?: string,"id"?: string,"invited_by"?: string,"last_sent_at"?: string | null,"organisation_id": string,"revoked_at"?: string | null,"revoked_by"?: string | null,"role": Database["public"]['Enums']["org_role"],"send_count"?: number
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"created_at"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"invited_by"?: string,"last_sent_at"?: string | null,"organisation_id"?: string,"revoked_at"?: string | null,"revoked_by"?: string | null,"role"?: Database["public"]['Enums']["org_role"],"send_count"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitations_accepted_by_fkey"
      columns: ["accepted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: false
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_revoked_by_fkey"
      columns: ["revoked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"job_request_brief_responses": {
                  Row: {
                    "answers": NonNullable<Json>,"job_request_id": string,"organisation_id": string,"template_version_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "answers"?: NonNullable<Json>,"job_request_id": string,"organisation_id": string,"template_version_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "answers"?: NonNullable<Json>,"job_request_id"?: string,"organisation_id"?: string,"template_version_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_request_brief_responses_job_request_id_fkey"
      columns: ["job_request_id"]
isOneToOne: true
      referencedRelation: "job_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_request_brief_responses_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: false
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_request_brief_responses_template_version_id_fkey"
      columns: ["template_version_id"]
isOneToOne: false
      referencedRelation: "brief_template_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_request_brief_responses_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"job_request_file_references": {
                  Row: {
                    "added_by": string | null,"created_at": string,"file_id": string,"job_request_id": string,"organisation_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"created_at"?: string,"file_id": string,"job_request_id": string,"organisation_id": string
                  }
                  Update: {
                    "added_by"?: string | null,"created_at"?: string,"file_id"?: string,"job_request_id"?: string,"organisation_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_request_file_references_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_request_file_references_file_id_organisation_id_fkey"
      columns: ["file_id","organisation_id"]
isOneToOne: false
      referencedRelation: "project_files"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "job_request_file_references_job_request_id_fkey"
      columns: ["job_request_id"]
isOneToOne: false
      referencedRelation: "job_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"job_request_updates": {
                  Row: {
                    "body": string | null,"created_at": string,"created_by": string | null,"id": string,"job_request_id": string,"kind": Database["public"]['Enums']["request_update_kind"],"metadata": NonNullable<Json>,"organisation_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"job_request_id": string,"kind": Database["public"]['Enums']["request_update_kind"],"metadata"?: NonNullable<Json>,"organisation_id": string
                  }
                  Update: {
                    "body"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"job_request_id"?: string,"kind"?: Database["public"]['Enums']["request_update_kind"],"metadata"?: NonNullable<Json>,"organisation_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_request_updates_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_request_updates_job_request_id_organisation_id_fkey"
      columns: ["job_request_id","organisation_id"]
isOneToOne: false
      referencedRelation: "job_requests"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"job_requests": {
                  Row: {
                    "additional_notes": string | null,"avoid_colours": string | null,"brief_template_version_id": string | null,"briefing_method": Database["public"]['Enums']["briefing_method"],"category_id": string | null,"created_at": string,"decided_at": string | null,"decision_note": string | null,"deliverables": string | null,"description": string | null,"desired_feeling": string | null,"dislikes": string | null,"duplicated_from_project_id": string | null,"duplicated_from_request_id": string | null,"id": string,"idempotency_key": string,"intended_use": string | null,"organisation_id": string,"preferred_colours": string | null,"preferred_deadline": string | null,"project_id": string | null,"review_keys": (string)[],"reviewed_by": string | null,"status": Database["public"]['Enums']["job_request_status"],"style_keywords": string | null,"submitted_at": string | null,"submitted_by": string,"submitted_snapshot": Json | null,"title": string,"typography_aesthetic": string | null,"updated_at": string,"work_type": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "additional_notes"?: string | null,"avoid_colours"?: string | null,"brief_template_version_id"?: string | null,"briefing_method"?: Database["public"]['Enums']["briefing_method"],"category_id"?: string | null,"created_at"?: string,"decided_at"?: string | null,"decision_note"?: string | null,"deliverables"?: string | null,"description"?: string | null,"desired_feeling"?: string | null,"dislikes"?: string | null,"duplicated_from_project_id"?: string | null,"duplicated_from_request_id"?: string | null,"id"?: string,"idempotency_key": string,"intended_use"?: string | null,"organisation_id": string,"preferred_colours"?: string | null,"preferred_deadline"?: string | null,"project_id"?: string | null,"review_keys"?: (string)[],"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["job_request_status"],"style_keywords"?: string | null,"submitted_at"?: string | null,"submitted_by"?: string,"submitted_snapshot"?: Json | null,"title": string,"typography_aesthetic"?: string | null,"updated_at"?: string,"work_type"?: string | null
                  }
                  Update: {
                    "additional_notes"?: string | null,"avoid_colours"?: string | null,"brief_template_version_id"?: string | null,"briefing_method"?: Database["public"]['Enums']["briefing_method"],"category_id"?: string | null,"created_at"?: string,"decided_at"?: string | null,"decision_note"?: string | null,"deliverables"?: string | null,"description"?: string | null,"desired_feeling"?: string | null,"dislikes"?: string | null,"duplicated_from_project_id"?: string | null,"duplicated_from_request_id"?: string | null,"id"?: string,"idempotency_key"?: string,"intended_use"?: string | null,"organisation_id"?: string,"preferred_colours"?: string | null,"preferred_deadline"?: string | null,"project_id"?: string | null,"review_keys"?: (string)[],"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["job_request_status"],"style_keywords"?: string | null,"submitted_at"?: string | null,"submitted_by"?: string,"submitted_snapshot"?: Json | null,"title"?: string,"typography_aesthetic"?: string | null,"updated_at"?: string,"work_type"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_requests_brief_template_version_id_fkey"
      columns: ["brief_template_version_id"]
isOneToOne: false
      referencedRelation: "brief_template_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_requests_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "project_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_requests_duplicated_from_project_id_fkey"
      columns: ["duplicated_from_project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_requests_duplicated_from_request_id_fkey"
      columns: ["duplicated_from_request_id"]
isOneToOne: false
      referencedRelation: "job_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_requests_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: false
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_requests_project_id_organisation_id_fkey"
      columns: ["project_id","organisation_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "job_requests_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_requests_submitted_by_fkey"
      columns: ["submitted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"launch_checklist_templates": {
                  Row: {
                    "id": string,"is_active": boolean,"label": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"is_active"?: boolean,"label": string,"sort_order"?: number
                  }
                  Update: {
                    "id"?: string,"is_active"?: boolean,"label"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"moodboard_items": {
                  Row: {
                    "caption": string | null,"created_at": string,"created_by": string,"dislikes_notes": string | null,"external_url": string | null,"id": string,"item_type": Database["public"]['Enums']["moodboard_item_type"],"likes_notes": string | null,"moodboard_id": string,"organisation_id": string,"project_file_id": string | null,"removed_at": string | null,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "caption"?: string | null,"created_at"?: string,"created_by"?: string,"dislikes_notes"?: string | null,"external_url"?: string | null,"id"?: string,"item_type": Database["public"]['Enums']["moodboard_item_type"],"likes_notes"?: string | null,"moodboard_id": string,"organisation_id": string,"project_file_id"?: string | null,"removed_at"?: string | null,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "caption"?: string | null,"created_at"?: string,"created_by"?: string,"dislikes_notes"?: string | null,"external_url"?: string | null,"id"?: string,"item_type"?: Database["public"]['Enums']["moodboard_item_type"],"likes_notes"?: string | null,"moodboard_id"?: string,"organisation_id"?: string,"project_file_id"?: string | null,"removed_at"?: string | null,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "moodboard_items_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "moodboard_items_moodboard_id_organisation_id_fkey"
      columns: ["moodboard_id","organisation_id"]
isOneToOne: false
      referencedRelation: "project_moodboards"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "moodboard_items_project_file_id_organisation_id_fkey"
      columns: ["project_file_id","organisation_id"]
isOneToOne: false
      referencedRelation: "project_files"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"moodboard_revisions": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"moodboard_id": string,"organisation_id": string,"snapshot": NonNullable<Json>,"summary": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"moodboard_id": string,"organisation_id": string,"snapshot": NonNullable<Json>,"summary"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"moodboard_id"?: string,"organisation_id"?: string,"snapshot"?: NonNullable<Json>,"summary"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "moodboard_revisions_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "moodboard_revisions_moodboard_id_organisation_id_fkey"
      columns: ["moodboard_id","organisation_id"]
isOneToOne: false
      referencedRelation: "project_moodboards"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"notification_deliveries": {
                  Row: {
                    "attempt": number,"attempted_at": string,"error": string | null,"id": number,"outbox_id": string,"provider": string,"provider_message_id": string | null,"status": Database["public"]['Enums']["delivery_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "attempt": number,"attempted_at"?: string,"error"?: string | null,"id"?: never,"outbox_id": string,"provider": string,"provider_message_id"?: string | null,"status": Database["public"]['Enums']["delivery_status"]
                  }
                  Update: {
                    "attempt"?: number,"attempted_at"?: string,"error"?: string | null,"id"?: never,"outbox_id"?: string,"provider"?: string,"provider_message_id"?: string | null,"status"?: Database["public"]['Enums']["delivery_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_deliveries_outbox_id_fkey"
      columns: ["outbox_id"]
isOneToOne: false
      referencedRelation: "notification_outbox"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_outbox": {
                  Row: {
                    "attempts": number,"created_at": string,"dedupe_key": string,"event_type": string,"id": string,"last_error": string | null,"locked_at": string | null,"locked_by": string | null,"max_attempts": number,"next_attempt_at": string,"organisation_id": string | null,"payload": NonNullable<Json>,"project_id": string | null,"recipient_email": string,"recipient_user_id": string | null,"sent_at": string | null,"status": Database["public"]['Enums']["outbox_status"],"template": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"created_at"?: string,"dedupe_key": string,"event_type": string,"id"?: string,"last_error"?: string | null,"locked_at"?: string | null,"locked_by"?: string | null,"max_attempts"?: number,"next_attempt_at"?: string,"organisation_id"?: string | null,"payload"?: NonNullable<Json>,"project_id"?: string | null,"recipient_email": string,"recipient_user_id"?: string | null,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["outbox_status"],"template": string
                  }
                  Update: {
                    "attempts"?: number,"created_at"?: string,"dedupe_key"?: string,"event_type"?: string,"id"?: string,"last_error"?: string | null,"locked_at"?: string | null,"locked_by"?: string | null,"max_attempts"?: number,"next_attempt_at"?: string,"organisation_id"?: string | null,"payload"?: NonNullable<Json>,"project_id"?: string | null,"recipient_email"?: string,"recipient_user_id"?: string | null,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["outbox_status"],"template"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_outbox_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: false
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notification_outbox_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notification_outbox_recipient_user_id_fkey"
      columns: ["recipient_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"onboarding_template_items": {
                  Row: {
                    "brand_section": Database["public"]['Enums']["brand_asset_section"] | null,"help_text": string | null,"id": string,"kind": string,"required": boolean,"sort_order": number,"template_id": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_section"?: Database["public"]['Enums']["brand_asset_section"] | null,"help_text"?: string | null,"id"?: string,"kind"?: string,"required"?: boolean,"sort_order"?: number,"template_id": string,"title": string
                  }
                  Update: {
                    "brand_section"?: Database["public"]['Enums']["brand_asset_section"] | null,"help_text"?: string | null,"id"?: string,"kind"?: string,"required"?: boolean,"sort_order"?: number,"template_id"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "onboarding_template_items_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "onboarding_templates"
      referencedColumns: ["id"]
    }
                  ]
                },"onboarding_templates": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"created_by": string | null,"description": string | null,"id": string,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "onboarding_templates_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"organisation_memberships": {
                  Row: {
                    "created_at": string,"created_by": string | null,"deactivated_at": string | null,"deactivated_by": string | null,"id": string,"organisation_id": string,"role": Database["public"]['Enums']["org_role"],"status": Database["public"]['Enums']["account_status"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"deactivated_at"?: string | null,"deactivated_by"?: string | null,"id"?: string,"organisation_id": string,"role": Database["public"]['Enums']["org_role"],"status"?: Database["public"]['Enums']["account_status"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"deactivated_at"?: string | null,"deactivated_by"?: string | null,"id"?: string,"organisation_id"?: string,"role"?: Database["public"]['Enums']["org_role"],"status"?: Database["public"]['Enums']["account_status"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "organisation_memberships_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "organisation_memberships_deactivated_by_fkey"
      columns: ["deactivated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "organisation_memberships_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: false
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "organisation_memberships_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"organisation_onboarding": {
                  Row: {
                    "assigned_at": string,"assigned_by": string | null,"completed_at": string | null,"id": string,"name": string,"organisation_id": string,"template_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_at"?: string,"assigned_by"?: string | null,"completed_at"?: string | null,"id"?: string,"name": string,"organisation_id": string,"template_id"?: string | null
                  }
                  Update: {
                    "assigned_at"?: string,"assigned_by"?: string | null,"completed_at"?: string | null,"id"?: string,"name"?: string,"organisation_id"?: string,"template_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "organisation_onboarding_assigned_by_fkey"
      columns: ["assigned_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "organisation_onboarding_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: false
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "organisation_onboarding_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "onboarding_templates"
      referencedColumns: ["id"]
    }
                  ]
                },"organisation_onboarding_tasks": {
                  Row: {
                    "brand_asset_id": string | null,"brand_section": Database["public"]['Enums']["brand_asset_section"] | null,"completed_at": string | null,"completed_by": string | null,"help_text": string | null,"id": string,"kind": string,"note": string | null,"onboarding_id": string,"organisation_id": string,"required": boolean,"sort_order": number,"status": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_asset_id"?: string | null,"brand_section"?: Database["public"]['Enums']["brand_asset_section"] | null,"completed_at"?: string | null,"completed_by"?: string | null,"help_text"?: string | null,"id"?: string,"kind": string,"note"?: string | null,"onboarding_id": string,"organisation_id": string,"required": boolean,"sort_order"?: number,"status"?: string,"title": string
                  }
                  Update: {
                    "brand_asset_id"?: string | null,"brand_section"?: Database["public"]['Enums']["brand_asset_section"] | null,"completed_at"?: string | null,"completed_by"?: string | null,"help_text"?: string | null,"id"?: string,"kind"?: string,"note"?: string | null,"onboarding_id"?: string,"organisation_id"?: string,"required"?: boolean,"sort_order"?: number,"status"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "organisation_onboarding_tasks_brand_asset_id_fkey"
      columns: ["brand_asset_id"]
isOneToOne: false
      referencedRelation: "brand_assets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "organisation_onboarding_tasks_completed_by_fkey"
      columns: ["completed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "organisation_onboarding_tasks_onboarding_id_organisation_i_fkey"
      columns: ["onboarding_id","organisation_id"]
isOneToOne: false
      referencedRelation: "organisation_onboarding"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"organisations": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"name": string,"reminder_steps": (number)[],"reminders_enabled": boolean,"slug": string,"status": Database["public"]['Enums']["organisation_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"reminder_steps"?: (number)[],"reminders_enabled"?: boolean,"slug": string,"status"?: Database["public"]['Enums']["organisation_status"],"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"reminder_steps"?: (number)[],"reminders_enabled"?: boolean,"slug"?: string,"status"?: Database["public"]['Enums']["organisation_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "organisations_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"package_final_files": {
                  Row: {
                    "batch_id": string,"file_id": string,"note": string | null,"organisation_id": string,"proof_package_id": string,"published_at": string,"published_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_id": string,"file_id": string,"note"?: string | null,"organisation_id": string,"proof_package_id": string,"published_at"?: string,"published_by"?: string
                  }
                  Update: {
                    "batch_id"?: string,"file_id"?: string,"note"?: string | null,"organisation_id"?: string,"proof_package_id"?: string,"published_at"?: string,"published_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "package_final_files_file_id_organisation_id_fkey"
      columns: ["file_id","organisation_id"]
isOneToOne: false
      referencedRelation: "project_files"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "package_final_files_proof_package_id_organisation_id_fkey"
      columns: ["proof_package_id","organisation_id"]
isOneToOne: false
      referencedRelation: "proof_packages"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "package_final_files_published_by_fkey"
      columns: ["published_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "can_approve_internally": boolean,"created_at": string,"deactivated_at": string | null,"deactivated_by": string | null,"email": string,"full_name": string | null,"id": string,"is_admin": boolean,"phone": string | null,"status": Database["public"]['Enums']["account_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "can_approve_internally"?: boolean,"created_at"?: string,"deactivated_at"?: string | null,"deactivated_by"?: string | null,"email": string,"full_name"?: string | null,"id": string,"is_admin"?: boolean,"phone"?: string | null,"status"?: Database["public"]['Enums']["account_status"],"updated_at"?: string
                  }
                  Update: {
                    "can_approve_internally"?: boolean,"created_at"?: string,"deactivated_at"?: string | null,"deactivated_by"?: string | null,"email"?: string,"full_name"?: string | null,"id"?: string,"is_admin"?: boolean,"phone"?: string | null,"status"?: Database["public"]['Enums']["account_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_deactivated_by_fkey"
      columns: ["deactivated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"project_brand_asset_references": {
                  Row: {
                    "added_by": string | null,"asset_version_id": string,"created_at": string,"id": string,"job_request_id": string | null,"organisation_id": string,"project_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"asset_version_id": string,"created_at"?: string,"id"?: string,"job_request_id"?: string | null,"organisation_id": string,"project_id"?: string | null
                  }
                  Update: {
                    "added_by"?: string | null,"asset_version_id"?: string,"created_at"?: string,"id"?: string,"job_request_id"?: string | null,"organisation_id"?: string,"project_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_brand_asset_reference_asset_version_id_organisatio_fkey"
      columns: ["asset_version_id","organisation_id"]
isOneToOne: false
      referencedRelation: "brand_asset_versions"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "project_brand_asset_references_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_brand_asset_references_job_request_id_fkey"
      columns: ["job_request_id"]
isOneToOne: false
      referencedRelation: "job_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_brand_asset_references_project_id_organisation_id_fkey"
      columns: ["project_id","organisation_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"project_categories": {
                  Row: {
                    "created_at": string,"id": string,"is_active": boolean,"name": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"name": string,"sort_order"?: number
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"project_files": {
                  Row: {
                    "brand_profile_id": string | null,"bucket": string,"category": Database["public"]['Enums']["file_category"],"client_visible": boolean,"created_at": string,"deleted_at": string | null,"id": string,"job_request_id": string | null,"message_id": string | null,"mime_type": string | null,"object_path": string,"organisation_id": string,"original_filename": string,"project_id": string | null,"released_at": string | null,"scan_attempts": number,"scan_error": string | null,"scan_locked_at": string | null,"scan_status": Database["public"]['Enums']["scan_status"],"scanned_at": string | null,"sha256": string | null,"size_bytes": number,"status": Database["public"]['Enums']["file_status"],"upload_completed_at": string | null,"uploaded_by": string,"visibility_changed_at": string | null,"visibility_changed_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_profile_id"?: string | null,"bucket": string,"category": Database["public"]['Enums']["file_category"],"client_visible"?: boolean,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"job_request_id"?: string | null,"message_id"?: string | null,"mime_type"?: string | null,"object_path": string,"organisation_id": string,"original_filename": string,"project_id"?: string | null,"released_at"?: string | null,"scan_attempts"?: number,"scan_error"?: string | null,"scan_locked_at"?: string | null,"scan_status"?: Database["public"]['Enums']["scan_status"],"scanned_at"?: string | null,"sha256"?: string | null,"size_bytes": number,"status"?: Database["public"]['Enums']["file_status"],"upload_completed_at"?: string | null,"uploaded_by"?: string,"visibility_changed_at"?: string | null,"visibility_changed_by"?: string | null
                  }
                  Update: {
                    "brand_profile_id"?: string | null,"bucket"?: string,"category"?: Database["public"]['Enums']["file_category"],"client_visible"?: boolean,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"job_request_id"?: string | null,"message_id"?: string | null,"mime_type"?: string | null,"object_path"?: string,"organisation_id"?: string,"original_filename"?: string,"project_id"?: string | null,"released_at"?: string | null,"scan_attempts"?: number,"scan_error"?: string | null,"scan_locked_at"?: string | null,"scan_status"?: Database["public"]['Enums']["scan_status"],"scanned_at"?: string | null,"sha256"?: string | null,"size_bytes"?: number,"status"?: Database["public"]['Enums']["file_status"],"upload_completed_at"?: string | null,"uploaded_by"?: string,"visibility_changed_at"?: string | null,"visibility_changed_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_files_brand_fk"
      columns: ["brand_profile_id","organisation_id"]
isOneToOne: false
      referencedRelation: "brand_profiles"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "project_files_job_request_id_organisation_id_fkey"
      columns: ["job_request_id","organisation_id"]
isOneToOne: false
      referencedRelation: "job_requests"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "project_files_message_id_organisation_id_fkey"
      columns: ["message_id","organisation_id"]
isOneToOne: false
      referencedRelation: "project_messages"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "project_files_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: false
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_files_project_id_organisation_id_fkey"
      columns: ["project_id","organisation_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "project_files_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_files_visibility_changed_by_fkey"
      columns: ["visibility_changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"project_memberships": {
                  Row: {
                    "added_by": string | null,"created_at": string,"organisation_id": string,"project_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"created_at"?: string,"organisation_id": string,"project_id": string,"user_id": string
                  }
                  Update: {
                    "added_by"?: string | null,"created_at"?: string,"organisation_id"?: string,"project_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_memberships_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_memberships_organisation_id_user_id_fkey"
      columns: ["organisation_id","user_id"]
isOneToOne: false
      referencedRelation: "organisation_memberships"
      referencedColumns: ["organisation_id","user_id"]
    },{
      foreignKeyName: "project_memberships_project_id_organisation_id_fkey"
      columns: ["project_id","organisation_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "project_memberships_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"project_messages": {
                  Row: {
                    "author_id": string,"body": string,"created_at": string,"id": string,"idempotency_key": string,"organisation_id": string,"project_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string,"body": string,"created_at"?: string,"id"?: string,"idempotency_key": string,"organisation_id": string,"project_id": string
                  }
                  Update: {
                    "author_id"?: string,"body"?: string,"created_at"?: string,"id"?: string,"idempotency_key"?: string,"organisation_id"?: string,"project_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_messages_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_messages_project_id_organisation_id_fkey"
      columns: ["project_id","organisation_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"project_moodboards": {
                  Row: {
                    "created_at": string,"created_by": string,"description": string | null,"id": string,"job_request_id": string | null,"last_revised_at": string | null,"organisation_id": string,"project_id": string | null,"status": Database["public"]['Enums']["moodboard_status"],"submitted_at": string | null,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string,"description"?: string | null,"id"?: string,"job_request_id"?: string | null,"last_revised_at"?: string | null,"organisation_id": string,"project_id"?: string | null,"status"?: Database["public"]['Enums']["moodboard_status"],"submitted_at"?: string | null,"title"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"description"?: string | null,"id"?: string,"job_request_id"?: string | null,"last_revised_at"?: string | null,"organisation_id"?: string,"project_id"?: string | null,"status"?: Database["public"]['Enums']["moodboard_status"],"submitted_at"?: string | null,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_moodboards_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_moodboards_job_request_id_organisation_id_fkey"
      columns: ["job_request_id","organisation_id"]
isOneToOne: false
      referencedRelation: "job_requests"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "project_moodboards_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: false
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_moodboards_project_id_organisation_id_fkey"
      columns: ["project_id","organisation_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"projects": {
                  Row: {
                    "agreed_completion_date": string | null,"archived_at": string | null,"assigned_admin_id": string | null,"category_id": string | null,"client_signoff_required": boolean,"created_at": string,"created_by": string | null,"creative_brief": string | null,"description": string | null,"id": string,"last_activity_at": string,"organisation_id": string,"priority": Database["public"]['Enums']["project_priority"],"reference": string,"repeat_of_project_id": string | null,"requested_completion_date": string | null,"source_job_request_id": string | null,"status": Database["public"]['Enums']["project_status"],"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agreed_completion_date"?: string | null,"archived_at"?: string | null,"assigned_admin_id"?: string | null,"category_id"?: string | null,"client_signoff_required"?: boolean,"created_at"?: string,"created_by"?: string | null,"creative_brief"?: string | null,"description"?: string | null,"id"?: string,"last_activity_at"?: string,"organisation_id": string,"priority"?: Database["public"]['Enums']["project_priority"],"reference"?: string,"repeat_of_project_id"?: string | null,"requested_completion_date"?: string | null,"source_job_request_id"?: string | null,"status"?: Database["public"]['Enums']["project_status"],"title": string,"updated_at"?: string
                  }
                  Update: {
                    "agreed_completion_date"?: string | null,"archived_at"?: string | null,"assigned_admin_id"?: string | null,"category_id"?: string | null,"client_signoff_required"?: boolean,"created_at"?: string,"created_by"?: string | null,"creative_brief"?: string | null,"description"?: string | null,"id"?: string,"last_activity_at"?: string,"organisation_id"?: string,"priority"?: Database["public"]['Enums']["project_priority"],"reference"?: string,"repeat_of_project_id"?: string | null,"requested_completion_date"?: string | null,"source_job_request_id"?: string | null,"status"?: Database["public"]['Enums']["project_status"],"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "projects_assigned_admin_id_fkey"
      columns: ["assigned_admin_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "projects_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "project_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "projects_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "projects_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: false
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "projects_repeat_of_project_id_fkey"
      columns: ["repeat_of_project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "projects_source_request_fk"
      columns: ["source_job_request_id","organisation_id"]
isOneToOne: false
      referencedRelation: "job_requests"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"proof_package_reviewers": {
                  Row: {
                    "added_by": string | null,"created_at": string,"organisation_id": string,"proof_package_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"created_at"?: string,"organisation_id": string,"proof_package_id": string,"user_id": string
                  }
                  Update: {
                    "added_by"?: string | null,"created_at"?: string,"organisation_id"?: string,"proof_package_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "proof_package_reviewers_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proof_package_reviewers_organisation_id_user_id_fkey"
      columns: ["organisation_id","user_id"]
isOneToOne: false
      referencedRelation: "organisation_memberships"
      referencedColumns: ["organisation_id","user_id"]
    },{
      foreignKeyName: "proof_package_reviewers_proof_package_id_organisation_id_fkey"
      columns: ["proof_package_id","organisation_id"]
isOneToOne: false
      referencedRelation: "proof_packages"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "proof_package_reviewers_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"proof_packages": {
                  Row: {
                    "client_checklist_template_id": string | null,"concept_allow_changes": boolean,"concept_allow_multiple": boolean,"concept_allow_none": boolean,"concept_allow_ranking": boolean,"concept_closed_at": string | null,"concept_final_restricted": boolean,"concept_publish_key": string | null,"concept_published_at": string | null,"created_at": string,"created_by": string,"current_version_id": string | null,"description": string | null,"developed_from_concept_id": string | null,"id": string,"internal_checklist_template_id": string | null,"launch_status": Database["public"]['Enums']["website_launch_status"],"launched_at": string | null,"launched_by": string | null,"live_url": string | null,"organisation_id": string,"project_id": string,"proof_type": Database["public"]['Enums']["proof_type"],"ready_for_launch_at": string | null,"ready_for_launch_by": string | null,"reminder_steps": (number)[] | null,"reminders_paused": boolean,"selected_response_id": string | null,"staging_credential_secret_id": string | null,"staging_origin": string | null,"status": Database["public"]['Enums']["proof_status"],"title": string,"updated_at": string,"website_name": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "client_checklist_template_id"?: string | null,"concept_allow_changes"?: boolean,"concept_allow_multiple"?: boolean,"concept_allow_none"?: boolean,"concept_allow_ranking"?: boolean,"concept_closed_at"?: string | null,"concept_final_restricted"?: boolean,"concept_publish_key"?: string | null,"concept_published_at"?: string | null,"created_at"?: string,"created_by"?: string,"current_version_id"?: string | null,"description"?: string | null,"developed_from_concept_id"?: string | null,"id"?: string,"internal_checklist_template_id"?: string | null,"launch_status"?: Database["public"]['Enums']["website_launch_status"],"launched_at"?: string | null,"launched_by"?: string | null,"live_url"?: string | null,"organisation_id": string,"project_id": string,"proof_type"?: Database["public"]['Enums']["proof_type"],"ready_for_launch_at"?: string | null,"ready_for_launch_by"?: string | null,"reminder_steps"?: (number)[] | null,"reminders_paused"?: boolean,"selected_response_id"?: string | null,"staging_credential_secret_id"?: string | null,"staging_origin"?: string | null,"status"?: Database["public"]['Enums']["proof_status"],"title": string,"updated_at"?: string,"website_name"?: string | null
                  }
                  Update: {
                    "client_checklist_template_id"?: string | null,"concept_allow_changes"?: boolean,"concept_allow_multiple"?: boolean,"concept_allow_none"?: boolean,"concept_allow_ranking"?: boolean,"concept_closed_at"?: string | null,"concept_final_restricted"?: boolean,"concept_publish_key"?: string | null,"concept_published_at"?: string | null,"created_at"?: string,"created_by"?: string,"current_version_id"?: string | null,"description"?: string | null,"developed_from_concept_id"?: string | null,"id"?: string,"internal_checklist_template_id"?: string | null,"launch_status"?: Database["public"]['Enums']["website_launch_status"],"launched_at"?: string | null,"launched_by"?: string | null,"live_url"?: string | null,"organisation_id"?: string,"project_id"?: string,"proof_type"?: Database["public"]['Enums']["proof_type"],"ready_for_launch_at"?: string | null,"ready_for_launch_by"?: string | null,"reminder_steps"?: (number)[] | null,"reminders_paused"?: boolean,"selected_response_id"?: string | null,"staging_credential_secret_id"?: string | null,"staging_origin"?: string | null,"status"?: Database["public"]['Enums']["proof_status"],"title"?: string,"updated_at"?: string,"website_name"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "proof_packages_client_checklist_template_id_fkey"
      columns: ["client_checklist_template_id"]
isOneToOne: false
      referencedRelation: "approval_checklist_templates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proof_packages_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proof_packages_current_version_fk"
      columns: ["current_version_id","id"]
isOneToOne: false
      referencedRelation: "artwork_versions"
      referencedColumns: ["id","proof_package_id"]
    },{
      foreignKeyName: "proof_packages_developed_from_fk"
      columns: ["developed_from_concept_id"]
isOneToOne: false
      referencedRelation: "design_concepts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proof_packages_internal_checklist_template_id_fkey"
      columns: ["internal_checklist_template_id"]
isOneToOne: false
      referencedRelation: "approval_checklist_templates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proof_packages_launched_by_fkey"
      columns: ["launched_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proof_packages_project_id_organisation_id_fkey"
      columns: ["project_id","organisation_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "proof_packages_ready_for_launch_by_fkey"
      columns: ["ready_for_launch_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proof_packages_selected_response_fk"
      columns: ["selected_response_id"]
isOneToOne: false
      referencedRelation: "concept_responses"
      referencedColumns: ["id"]
    }
                  ]
                },"proof_reminders": {
                  Row: {
                    "artwork_version_id": string,"created_at": string,"created_by": string | null,"id": string,"kind": string,"organisation_id": string,"outcome": string,"project_id": string,"proof_package_id": string,"recipients": number,"review_date": string | null,"step": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "artwork_version_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind": string,"organisation_id": string,"outcome": string,"project_id": string,"proof_package_id": string,"recipients"?: number,"review_date"?: string | null,"step"?: number | null
                  }
                  Update: {
                    "artwork_version_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string,"organisation_id"?: string,"outcome"?: string,"project_id"?: string,"proof_package_id"?: string,"recipients"?: number,"review_date"?: string | null,"step"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "proof_reminders_artwork_version_id_organisation_id_fkey"
      columns: ["artwork_version_id","organisation_id"]
isOneToOne: false
      referencedRelation: "artwork_versions"
      referencedColumns: ["id","organisation_id"]
    },{
      foreignKeyName: "proof_reminders_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proof_reminders_proof_package_id_organisation_id_fkey"
      columns: ["proof_package_id","organisation_id"]
isOneToOne: false
      referencedRelation: "proof_packages"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"storage_alerts": {
                  Row: {
                    "allowance_bytes": number,"id": string,"raised_at": string,"threshold": number,"usage_bytes": number
                  }
                  ComputedFields: never
                  Insert: {
                    "allowance_bytes": number,"id"?: string,"raised_at"?: string,"threshold": number,"usage_bytes": number
                  }
                  Update: {
                    "allowance_bytes"?: number,"id"?: string,"raised_at"?: string,"threshold"?: number,"usage_bytes"?: number
                  }
                  Relationships: [
                    
                  ]
                },"storage_snapshots": {
                  Row: {
                    "allowance_bytes": number,"by_category": NonNullable<Json>,"by_organisation": NonNullable<Json>,"measured_at": string,"object_count": number,"taken_on": string,"total_bytes": number
                  }
                  ComputedFields: never
                  Insert: {
                    "allowance_bytes": number,"by_category"?: NonNullable<Json>,"by_organisation"?: NonNullable<Json>,"measured_at"?: string,"object_count": number,"taken_on": string,"total_bytes": number
                  }
                  Update: {
                    "allowance_bytes"?: number,"by_category"?: NonNullable<Json>,"by_organisation"?: NonNullable<Json>,"measured_at"?: string,"object_count"?: number,"taken_on"?: string,"total_bytes"?: number
                  }
                  Relationships: [
                    
                  ]
                },"website_launch_checks": {
                  Row: {
                    "done_at": string | null,"done_by": string | null,"id": string,"is_done": boolean,"label": string,"notes": string | null,"organisation_id": string,"proof_package_id": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "done_at"?: string | null,"done_by"?: string | null,"id"?: string,"is_done"?: boolean,"label": string,"notes"?: string | null,"organisation_id": string,"proof_package_id": string,"sort_order"?: number
                  }
                  Update: {
                    "done_at"?: string | null,"done_by"?: string | null,"id"?: string,"is_done"?: boolean,"label"?: string,"notes"?: string | null,"organisation_id"?: string,"proof_package_id"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "website_launch_checks_done_by_fkey"
      columns: ["done_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "website_launch_checks_proof_package_id_organisation_id_fkey"
      columns: ["proof_package_id","organisation_id"]
isOneToOne: false
      referencedRelation: "proof_packages"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"website_pages": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"created_by": string | null,"id": string,"organisation_id": string,"path": string,"proof_package_id": string,"sort_order": number,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"organisation_id": string,"path": string,"proof_package_id": string,"sort_order"?: number,"title": string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"organisation_id"?: string,"path"?: string,"proof_package_id"?: string,"sort_order"?: number,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "website_pages_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "website_pages_proof_package_id_organisation_id_fkey"
      columns: ["proof_package_id","organisation_id"]
isOneToOne: false
      referencedRelation: "proof_packages"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_invitation":
{ Args: { "p_token": string }; Returns: string
                           },
"accept_job_request":
{ Args: { "p_agreed_completion_date"?: string,"p_assigned_admin_id"?: string,"p_category_id"?: string,"p_job_request_id": string,"p_priority"?: Database["public"]['Enums']["project_priority"],"p_title"?: string }; Returns: string
                           },
"add_brand_asset":
{ Args: { "p_brand_profile_id": string,"p_description"?: string,"p_file_id": string,"p_section": Database["public"]['Enums']["brand_asset_section"],"p_title": string,"p_usage"?: string,"p_variant"?: string }; Returns: {
              "brand_profile_id": string,
"created_at": string,
"created_by": string | null,
"current_version_id": string | null,
"description": string | null,
"id": string,
"organisation_id": string,
"section": Database["public"]['Enums']["brand_asset_section"],
"source_project_id": string | null,
"status": Database["public"]['Enums']["brand_asset_status"],
"title": string,
"updated_at": string,
"usage": string | null,
"variant": string | null,
"verified_at": string | null,
"verified_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "brand_assets"
        isOneToOne: true
        isSetofReturn: false
      } },
"add_brand_asset_version":
{ Args: { "p_asset_id": string,"p_file_id": string,"p_note"?: string }; Returns: {
              "asset_id": string,
"created_at": string,
"created_by": string | null,
"file_id": string,
"id": string,
"note": string | null,
"organisation_id": string,
"version_number": number
            }
                          SetofOptions: {
        from: "*"
        to: "brand_asset_versions"
        isOneToOne: true
        isSetofReturn: false
      } },
"add_feedback_amendment":
{ Args: { "p_body": string,"p_feedback_id": string }; Returns: {
              "body": string,
"created_at": string,
"created_by": string | null,
"feedback_id": string,
"id": string,
"organisation_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "artwork_feedback_amendments"
        isOneToOne: true
        isSetofReturn: false
      } },
"add_job_request_reply":
{ Args: { "p_job_request_id": string,"p_message": string }; Returns: {
              "additional_notes": string | null,
"avoid_colours": string | null,
"brief_template_version_id": string | null,
"briefing_method": Database["public"]['Enums']["briefing_method"],
"category_id": string | null,
"created_at": string,
"decided_at": string | null,
"decision_note": string | null,
"deliverables": string | null,
"description": string | null,
"desired_feeling": string | null,
"dislikes": string | null,
"duplicated_from_project_id": string | null,
"duplicated_from_request_id": string | null,
"id": string,
"idempotency_key": string,
"intended_use": string | null,
"organisation_id": string,
"preferred_colours": string | null,
"preferred_deadline": string | null,
"project_id": string | null,
"review_keys": (string)[],
"reviewed_by": string | null,
"status": Database["public"]['Enums']["job_request_status"],
"style_keywords": string | null,
"submitted_at": string | null,
"submitted_by": string,
"submitted_snapshot": Json | null,
"title": string,
"typography_aesthetic": string | null,
"updated_at": string,
"work_type": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "job_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"add_version_file":
{ Args: { "p_file_id": string,"p_role"?: string,"p_version_id": string }; Returns: undefined
                           },
"admin_storage_usage":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"allowed_upload_extensions_check":
{ Args: { "p_filenames": (string)[] }; Returns: {
              "allowed": boolean,"filename": string
            }[]
                           },
"approve_artwork":
{ Args: { "p_artwork_version_id": string,"p_checklist"?: Json,"p_confirmed": boolean,"p_declaration_version": string,"p_idempotency_key": string }; Returns: {
              "approval_type": Database["public"]['Enums']["approval_type"],
"approved_at": string,
"approver_id": string | null,
"approver_role": string,
"artwork_filename": string,
"artwork_sha256": string | null,
"artwork_version_id": string,
"channel": Database["public"]['Enums']["approval_channel"],
"client_contact_name": string | null,
"client_contact_user_id": string | null,
"confirmation": NonNullable<Json>,
"declaration_text": string,
"declaration_version": string,
"evidence_file_id": string | null,
"evidence_notes": string | null,
"id": string,
"idempotency_key": string,
"organisation_id": string,
"permission_id": string | null,
"project_id": string,
"project_title": string,
"proof_package_id": string,
"received_at": string | null,
"recorded_by": string | null,
"version_number": number,
"website_deployment_ref": string | null,
"website_preview_url": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "artwork_approvals"
        isOneToOne: true
        isSetofReturn: false
      } },
"approve_internally":
{ Args: { "p_artwork_version_id": string,"p_checklist"?: Json,"p_confirmed": boolean,"p_declaration_version": string,"p_idempotency_key": string }; Returns: {
              "approval_type": Database["public"]['Enums']["approval_type"],
"approved_at": string,
"approver_id": string | null,
"approver_role": string,
"artwork_filename": string,
"artwork_sha256": string | null,
"artwork_version_id": string,
"channel": Database["public"]['Enums']["approval_channel"],
"client_contact_name": string | null,
"client_contact_user_id": string | null,
"confirmation": NonNullable<Json>,
"declaration_text": string,
"declaration_version": string,
"evidence_file_id": string | null,
"evidence_notes": string | null,
"id": string,
"idempotency_key": string,
"organisation_id": string,
"permission_id": string | null,
"project_id": string,
"project_title": string,
"proof_package_id": string,
"received_at": string | null,
"recorded_by": string | null,
"version_number": number,
"website_deployment_ref": string | null,
"website_preview_url": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "artwork_approvals"
        isOneToOne: true
        isSetofReturn: false
      } },
"assign_onboarding":
{ Args: { "p_organisation_id": string,"p_template_id": string }; Returns: {
              "assigned_at": string,
"assigned_by": string | null,
"completed_at": string | null,
"id": string,
"name": string,
"organisation_id": string,
"template_id": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "organisation_onboarding"
        isOneToOne: true
        isSetofReturn: false
      } },
"claim_files_for_preview":
{ Args: { "p_limit"?: number }; Returns: {
              "file_id": string,"object_path": string,"organisation_id": string,"original_filename": string
            }[]
                           },
"claim_files_for_scan":
{ Args: { "p_limit"?: number }; Returns: {
              "brand_profile_id": string | null,
"bucket": string,
"category": Database["public"]['Enums']["file_category"],
"client_visible": boolean,
"created_at": string,
"deleted_at": string | null,
"id": string,
"job_request_id": string | null,
"message_id": string | null,
"mime_type": string | null,
"object_path": string,
"organisation_id": string,
"original_filename": string,
"project_id": string | null,
"released_at": string | null,
"scan_attempts": number,
"scan_error": string | null,
"scan_locked_at": string | null,
"scan_status": Database["public"]['Enums']["scan_status"],
"scanned_at": string | null,
"sha256": string | null,
"size_bytes": number,
"status": Database["public"]['Enums']["file_status"],
"upload_completed_at": string | null,
"uploaded_by": string,
"visibility_changed_at": string | null,
"visibility_changed_by": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "project_files"
        isOneToOne: false
        isSetofReturn: true
      } },
"claim_notifications":
{ Args: { "p_limit"?: number,"p_worker": string }; Returns: {
              "attempts": number,
"created_at": string,
"dedupe_key": string,
"event_type": string,
"id": string,
"last_error": string | null,
"locked_at": string | null,
"locked_by": string | null,
"max_attempts": number,
"next_attempt_at": string,
"organisation_id": string | null,
"payload": NonNullable<Json>,
"project_id": string | null,
"recipient_email": string,
"recipient_user_id": string | null,
"sent_at": string | null,
"status": Database["public"]['Enums']["outbox_status"],
"template": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "notification_outbox"
        isOneToOne: false
        isSetofReturn: true
      } },
"cleanup_abandoned_uploads":
{ Args: { "p_older_than"?: string }; Returns: {
              "bucket": string,"object_path": string
            }[]
                           },
"complete_notification":
{ Args: { "p_error"?: string,"p_id": string,"p_provider": string,"p_provider_message_id"?: string,"p_success": boolean }; Returns: undefined
                           },
"complete_upload":
{ Args: { "p_file_id": string }; Returns: {
              "brand_profile_id": string | null,
"bucket": string,
"category": Database["public"]['Enums']["file_category"],
"client_visible": boolean,
"created_at": string,
"deleted_at": string | null,
"id": string,
"job_request_id": string | null,
"message_id": string | null,
"mime_type": string | null,
"object_path": string,
"organisation_id": string,
"original_filename": string,
"project_id": string | null,
"released_at": string | null,
"scan_attempts": number,
"scan_error": string | null,
"scan_locked_at": string | null,
"scan_status": Database["public"]['Enums']["scan_status"],
"scanned_at": string | null,
"sha256": string | null,
"size_bytes": number,
"status": Database["public"]['Enums']["file_status"],
"upload_completed_at": string | null,
"uploaded_by": string,
"visibility_changed_at": string | null,
"visibility_changed_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "project_files"
        isOneToOne: true
        isSetofReturn: false
      } },
"correct_feedback_diagnostics":
{ Args: { "p_diagnostics": Json,"p_item_id": string }; Returns: {
              "browser": string | null,
"created_at": string,
"device_type": string | null,
"feedback_item_id": string,
"id": string,
"organisation_id": string,
"os": string | null,
"recorded_by": string,
"same_device": boolean | null,
"sources": NonNullable<Json>,
"steps": string | null,
"supersedes_id": string | null,
"viewport_height": number | null,
"viewport_width": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "feedback_item_diagnostics"
        isOneToOne: true
        isSetofReturn: false
      } },
"create_brand_upload_slot":
{ Args: { "p_brand_profile_id": string,"p_filename": string,"p_mime_type"?: string,"p_size_bytes": number }; Returns: {
              "bucket": string,"file_id": string,"max_bytes": number,"object_path": string
            }[]
                           },
"create_proof_package":
{ Args: { "p_description"?: string,"p_project_id": string,"p_proof_type"?: Database["public"]['Enums']["proof_type"],"p_staging_origin"?: string,"p_title": string,"p_website_name"?: string }; Returns: {
              "client_checklist_template_id": string | null,
"concept_allow_changes": boolean,
"concept_allow_multiple": boolean,
"concept_allow_none": boolean,
"concept_allow_ranking": boolean,
"concept_closed_at": string | null,
"concept_final_restricted": boolean,
"concept_publish_key": string | null,
"concept_published_at": string | null,
"created_at": string,
"created_by": string,
"current_version_id": string | null,
"description": string | null,
"developed_from_concept_id": string | null,
"id": string,
"internal_checklist_template_id": string | null,
"launch_status": Database["public"]['Enums']["website_launch_status"],
"launched_at": string | null,
"launched_by": string | null,
"live_url": string | null,
"organisation_id": string,
"project_id": string,
"proof_type": Database["public"]['Enums']["proof_type"],
"ready_for_launch_at": string | null,
"ready_for_launch_by": string | null,
"reminder_steps": (number)[] | null,
"reminders_paused": boolean,
"selected_response_id": string | null,
"staging_credential_secret_id": string | null,
"staging_origin": string | null,
"status": Database["public"]['Enums']["proof_status"],
"title": string,
"updated_at": string,
"website_name": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "proof_packages"
        isOneToOne: true
        isSetofReturn: false
      } },
"create_upload_slot":
{ Args: { "p_category": Database["public"]['Enums']["file_category"],"p_client_visible"?: boolean,"p_filename": string,"p_job_request_id"?: string,"p_mime_type"?: string,"p_project_id"?: string,"p_size_bytes": number }; Returns: {
              "bucket": string,"file_id": string,"max_bytes": number,"object_path": string
            }[]
                           },
"decline_job_request":
{ Args: { "p_job_request_id": string,"p_note"?: string }; Returns: {
              "additional_notes": string | null,
"avoid_colours": string | null,
"brief_template_version_id": string | null,
"briefing_method": Database["public"]['Enums']["briefing_method"],
"category_id": string | null,
"created_at": string,
"decided_at": string | null,
"decision_note": string | null,
"deliverables": string | null,
"description": string | null,
"desired_feeling": string | null,
"dislikes": string | null,
"duplicated_from_project_id": string | null,
"duplicated_from_request_id": string | null,
"id": string,
"idempotency_key": string,
"intended_use": string | null,
"organisation_id": string,
"preferred_colours": string | null,
"preferred_deadline": string | null,
"project_id": string | null,
"review_keys": (string)[],
"reviewed_by": string | null,
"status": Database["public"]['Enums']["job_request_status"],
"style_keywords": string | null,
"submitted_at": string | null,
"submitted_by": string,
"submitted_snapshot": Json | null,
"title": string,
"typography_aesthetic": string | null,
"updated_at": string,
"work_type": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "job_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"develop_concept":
{ Args: { "p_concept_id": string,"p_title"?: string }; Returns: {
              "client_checklist_template_id": string | null,
"concept_allow_changes": boolean,
"concept_allow_multiple": boolean,
"concept_allow_none": boolean,
"concept_allow_ranking": boolean,
"concept_closed_at": string | null,
"concept_final_restricted": boolean,
"concept_publish_key": string | null,
"concept_published_at": string | null,
"created_at": string,
"created_by": string,
"current_version_id": string | null,
"description": string | null,
"developed_from_concept_id": string | null,
"id": string,
"internal_checklist_template_id": string | null,
"launch_status": Database["public"]['Enums']["website_launch_status"],
"launched_at": string | null,
"launched_by": string | null,
"live_url": string | null,
"organisation_id": string,
"project_id": string,
"proof_type": Database["public"]['Enums']["proof_type"],
"ready_for_launch_at": string | null,
"ready_for_launch_by": string | null,
"reminder_steps": (number)[] | null,
"reminders_paused": boolean,
"selected_response_id": string | null,
"staging_credential_secret_id": string | null,
"staging_origin": string | null,
"status": Database["public"]['Enums']["proof_status"],
"title": string,
"updated_at": string,
"website_name": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "proof_packages"
        isOneToOne: true
        isSetofReturn: false
      } },
"discard_draft_version":
{ Args: { "p_version_id": string }; Returns: undefined
                           },
"duplicate_brief_template":
{ Args: { "p_name": string,"p_template_id": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"current_version_id": string | null,
"description": string | null,
"id": string,
"is_fallback": boolean,
"name": string,
"status": Database["public"]['Enums']["brief_template_status"],
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "brief_templates"
        isOneToOne: true
        isSetofReturn: false
      } },
"duplicate_job_request":
{ Args: { "p_copy_files"?: boolean,"p_copy_moodboard"?: boolean,"p_idempotency_key"?: string,"p_source_project_id"?: string,"p_source_request_id"?: string }; Returns: {
              "additional_notes": string | null,
"avoid_colours": string | null,
"brief_template_version_id": string | null,
"briefing_method": Database["public"]['Enums']["briefing_method"],
"category_id": string | null,
"created_at": string,
"decided_at": string | null,
"decision_note": string | null,
"deliverables": string | null,
"description": string | null,
"desired_feeling": string | null,
"dislikes": string | null,
"duplicated_from_project_id": string | null,
"duplicated_from_request_id": string | null,
"id": string,
"idempotency_key": string,
"intended_use": string | null,
"organisation_id": string,
"preferred_colours": string | null,
"preferred_deadline": string | null,
"project_id": string | null,
"review_keys": (string)[],
"reviewed_by": string | null,
"status": Database["public"]['Enums']["job_request_status"],
"style_keywords": string | null,
"submitted_at": string | null,
"submitted_by": string,
"submitted_snapshot": Json | null,
"title": string,
"typography_aesthetic": string | null,
"updated_at": string,
"work_type": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "job_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"get_brief_missing":
{ Args: { "p_job_request_id": string }; Returns: (string)[]
                           },
"get_invitation_by_token":
{ Args: { "p_token": string }; Returns: {
              "account_exists": boolean,"email": string,"expires_at": string,"invitation_id": string,"organisation_name": string,"role": Database["public"]['Enums']["org_role"],"state": string
            }[]
                           },
"get_max_upload_bytes":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"mark_actions_seen":
{ Args: { "p_keys": (string)[] }; Returns: number
                           },
"mark_job_request_under_review":
{ Args: { "p_job_request_id": string }; Returns: undefined
                           },
"mint_invitation_token":
{ Args: { "p_invitation_id": string,"p_token_hash": string }; Returns: {
              "email": string,"expires_at": string,"organisation_name": string,"role": Database["public"]['Enums']["org_role"]
            }[]
                           },
"post_project_message":
{ Args: { "p_attachment_ids"?: (string)[],"p_body": string,"p_idempotency_key": string,"p_project_id": string }; Returns: string
                           },
"promote_file_to_brand_hub":
{ Args: { "p_brand_profile_id": string,"p_description"?: string,"p_file_id": string,"p_section": Database["public"]['Enums']["brand_asset_section"],"p_title": string }; Returns: {
              "brand_profile_id": string,
"created_at": string,
"created_by": string | null,
"current_version_id": string | null,
"description": string | null,
"id": string,
"organisation_id": string,
"section": Database["public"]['Enums']["brand_asset_section"],
"source_project_id": string | null,
"status": Database["public"]['Enums']["brand_asset_status"],
"title": string,
"updated_at": string,
"usage": string | null,
"variant": string | null,
"verified_at": string | null,
"verified_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "brand_assets"
        isOneToOne: true
        isSetofReturn: false
      } },
"publish_approval_checklist":
{ Args: { "p_template_id": string }; Returns: {
              "audience": string,
"created_at": string,
"created_by": string | null,
"current_version_id": string | null,
"description": string | null,
"id": string,
"name": string,
"status": Database["public"]['Enums']["brief_template_status"],
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "approval_checklist_templates"
        isOneToOne: true
        isSetofReturn: false
      } },
"publish_artwork_version":
{ Args: { "p_idempotency_key": string,"p_version_id": string }; Returns: {
              "change_summary": string | null,
"client_checklist_version_id": string | null,
"created_at": string,
"created_by": string,
"deployment_ref": string | null,
"file_id": string | null,
"id": string,
"internal_checklist_version_id": string | null,
"notes": string | null,
"organisation_id": string,
"preview_url": string | null,
"project_id": string,
"proof_package_id": string,
"publish_key": string | null,
"published_at": string | null,
"published_by": string | null,
"requested_review_date": string | null,
"review_status": Database["public"]['Enums']["version_review_status"],
"source_revision": string | null,
"status": Database["public"]['Enums']["artwork_version_status"],
"superseded_at": string | null,
"version_number": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "artwork_versions"
        isOneToOne: true
        isSetofReturn: false
      } },
"publish_brief_template":
{ Args: { "p_template_id": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"current_version_id": string | null,
"description": string | null,
"id": string,
"is_fallback": boolean,
"name": string,
"status": Database["public"]['Enums']["brief_template_status"],
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "brief_templates"
        isOneToOne: true
        isSetofReturn: false
      } },
"publish_concept_review":
{ Args: { "p_idempotency_key": string,"p_message"?: string,"p_package_id": string }; Returns: {
              "client_checklist_template_id": string | null,
"concept_allow_changes": boolean,
"concept_allow_multiple": boolean,
"concept_allow_none": boolean,
"concept_allow_ranking": boolean,
"concept_closed_at": string | null,
"concept_final_restricted": boolean,
"concept_publish_key": string | null,
"concept_published_at": string | null,
"created_at": string,
"created_by": string,
"current_version_id": string | null,
"description": string | null,
"developed_from_concept_id": string | null,
"id": string,
"internal_checklist_template_id": string | null,
"launch_status": Database["public"]['Enums']["website_launch_status"],
"launched_at": string | null,
"launched_by": string | null,
"live_url": string | null,
"organisation_id": string,
"project_id": string,
"proof_type": Database["public"]['Enums']["proof_type"],
"ready_for_launch_at": string | null,
"ready_for_launch_by": string | null,
"reminder_steps": (number)[] | null,
"reminders_paused": boolean,
"selected_response_id": string | null,
"staging_credential_secret_id": string | null,
"staging_origin": string | null,
"status": Database["public"]['Enums']["proof_status"],
"title": string,
"updated_at": string,
"website_name": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "proof_packages"
        isOneToOne: true
        isSetofReturn: false
      } },
"publish_final_files":
{ Args: { "p_file_ids": (string)[],"p_idempotency_key": string,"p_note": string,"p_package_id": string }; Returns: number
                           },
"record_artwork_approval":
{ Args: { "p_artwork_version_id": string,"p_channel": Database["public"]['Enums']["approval_channel"],"p_client_contact_name": string,"p_client_contact_user_id"?: string,"p_evidence_notes": string,"p_idempotency_key": string,"p_received_at": string }; Returns: {
              "approval_type": Database["public"]['Enums']["approval_type"],
"approved_at": string,
"approver_id": string | null,
"approver_role": string,
"artwork_filename": string,
"artwork_sha256": string | null,
"artwork_version_id": string,
"channel": Database["public"]['Enums']["approval_channel"],
"client_contact_name": string | null,
"client_contact_user_id": string | null,
"confirmation": NonNullable<Json>,
"declaration_text": string,
"declaration_version": string,
"evidence_file_id": string | null,
"evidence_notes": string | null,
"id": string,
"idempotency_key": string,
"organisation_id": string,
"permission_id": string | null,
"project_id": string,
"project_title": string,
"proof_package_id": string,
"received_at": string | null,
"recorded_by": string | null,
"version_number": number,
"website_deployment_ref": string | null,
"website_preview_url": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "artwork_approvals"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_certificate_download":
{ Args: { "p_approval_id": string }; Returns: undefined
                           },
"record_file_download":
{ Args: { "p_file_id": string }; Returns: boolean
                           },
"record_file_preview":
{ Args: { "p_detail"?: string,"p_file_id": string,"p_page_count"?: number,"p_pages"?: Json,"p_status": string }; Returns: undefined
                           },
"record_scan_result":
{ Args: { "p_detail"?: string,"p_file_id": string,"p_result": string,"p_sha256"?: string,"p_size_bytes"?: number }; Returns: {
              "brand_profile_id": string | null,
"bucket": string,
"category": Database["public"]['Enums']["file_category"],
"client_visible": boolean,
"created_at": string,
"deleted_at": string | null,
"id": string,
"job_request_id": string | null,
"message_id": string | null,
"mime_type": string | null,
"object_path": string,
"organisation_id": string,
"original_filename": string,
"project_id": string | null,
"released_at": string | null,
"scan_attempts": number,
"scan_error": string | null,
"scan_locked_at": string | null,
"scan_status": Database["public"]['Enums']["scan_status"],
"scanned_at": string | null,
"sha256": string | null,
"size_bytes": number,
"status": Database["public"]['Enums']["file_status"],
"upload_completed_at": string | null,
"uploaded_by": string,
"visibility_changed_at": string | null,
"visibility_changed_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "project_files"
        isOneToOne: true
        isSetofReturn: false
      } },
"reference_brand_asset":
{ Args: { "p_asset_id": string,"p_job_request_id"?: string,"p_project_id"?: string }; Returns: {
              "added_by": string | null,
"asset_version_id": string,
"created_at": string,
"id": string,
"job_request_id": string | null,
"organisation_id": string,
"project_id": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "project_brand_asset_references"
        isOneToOne: true
        isSetofReturn: false
      } },
"remove_brand_asset_reference":
{ Args: { "p_reference_id": string }; Returns: undefined
                           },
"remove_file":
{ Args: { "p_file_id": string }; Returns: {
              "bucket": string,"object_path": string
            }[]
                           },
"remove_request_file_reference":
{ Args: { "p_file_id": string,"p_job_request_id": string }; Returns: undefined
                           },
"remove_version_file":
{ Args: { "p_file_id": string,"p_version_id": string }; Returns: undefined
                           },
"reorder_moodboard_items":
{ Args: { "p_item_ids": (string)[],"p_moodboard_id": string }; Returns: undefined
                           },
"repeat_project":
{ Args: { "p_project_id": string,"p_title": string }; Returns: {
              "agreed_completion_date": string | null,
"archived_at": string | null,
"assigned_admin_id": string | null,
"category_id": string | null,
"client_signoff_required": boolean,
"created_at": string,
"created_by": string | null,
"creative_brief": string | null,
"description": string | null,
"id": string,
"last_activity_at": string,
"organisation_id": string,
"priority": Database["public"]['Enums']["project_priority"],
"reference": string,
"repeat_of_project_id": string | null,
"requested_completion_date": string | null,
"source_job_request_id": string | null,
"status": Database["public"]['Enums']["project_status"],
"title": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "projects"
        isOneToOne: true
        isSetofReturn: false
      } },
"request_more_information":
{ Args: { "p_job_request_id": string,"p_message": string }; Returns: {
              "additional_notes": string | null,
"avoid_colours": string | null,
"brief_template_version_id": string | null,
"briefing_method": Database["public"]['Enums']["briefing_method"],
"category_id": string | null,
"created_at": string,
"decided_at": string | null,
"decision_note": string | null,
"deliverables": string | null,
"description": string | null,
"desired_feeling": string | null,
"dislikes": string | null,
"duplicated_from_project_id": string | null,
"duplicated_from_request_id": string | null,
"id": string,
"idempotency_key": string,
"intended_use": string | null,
"organisation_id": string,
"preferred_colours": string | null,
"preferred_deadline": string | null,
"project_id": string | null,
"review_keys": (string)[],
"reviewed_by": string | null,
"status": Database["public"]['Enums']["job_request_status"],
"style_keywords": string | null,
"submitted_at": string | null,
"submitted_by": string,
"submitted_snapshot": Json | null,
"title": string,
"typography_aesthetic": string | null,
"updated_at": string,
"work_type": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "job_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"resend_invitation":
{ Args: { "p_invitation_id": string }; Returns: undefined
                           },
"retry_notification":
{ Args: { "p_id": string }; Returns: undefined
                           },
"reveal_staging_credentials":
{ Args: { "p_package_id": string }; Returns: {
              "password": string,"username": string
            }[]
                           },
"run_review_reminders":
{ Args: { "p_now"?: string }; Returns: Json
                           },
"save_brief_answers":
{ Args: { "p_answers": Json,"p_job_request_id": string }; Returns: Json
                           },
"save_draft_version":
{ Args: { "p_deployment_ref"?: string,"p_notes"?: string,"p_package_id": string,"p_preview_url"?: string,"p_requested_review_date"?: string,"p_source_revision"?: string }; Returns: {
              "change_summary": string | null,
"client_checklist_version_id": string | null,
"created_at": string,
"created_by": string,
"deployment_ref": string | null,
"file_id": string | null,
"id": string,
"internal_checklist_version_id": string | null,
"notes": string | null,
"organisation_id": string,
"preview_url": string | null,
"project_id": string,
"proof_package_id": string,
"publish_key": string | null,
"published_at": string | null,
"published_by": string | null,
"requested_review_date": string | null,
"review_status": Database["public"]['Enums']["version_review_status"],
"source_revision": string | null,
"status": Database["public"]['Enums']["artwork_version_status"],
"superseded_at": string | null,
"version_number": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "artwork_versions"
        isOneToOne: true
        isSetofReturn: false
      } },
"send_review_reminder_now":
{ Args: { "p_package_id": string }; Returns: number
                           },
"set_approval_checklist_archived":
{ Args: { "p_archived": boolean,"p_template_id": string }; Returns: {
              "audience": string,
"created_at": string,
"created_by": string | null,
"current_version_id": string | null,
"description": string | null,
"id": string,
"name": string,
"status": Database["public"]['Enums']["brief_template_status"],
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "approval_checklist_templates"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_brand_asset_status":
{ Args: { "p_asset_id": string,"p_status": Database["public"]['Enums']["brand_asset_status"] }; Returns: {
              "brand_profile_id": string,
"created_at": string,
"created_by": string | null,
"current_version_id": string | null,
"description": string | null,
"id": string,
"organisation_id": string,
"section": Database["public"]['Enums']["brand_asset_section"],
"source_project_id": string | null,
"status": Database["public"]['Enums']["brand_asset_status"],
"title": string,
"updated_at": string,
"usage": string | null,
"variant": string | null,
"verified_at": string | null,
"verified_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "brand_assets"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_brief_template_archived":
{ Args: { "p_archived": boolean,"p_template_id": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"current_version_id": string | null,
"description": string | null,
"id": string,
"is_fallback": boolean,
"name": string,
"status": Database["public"]['Enums']["brief_template_status"],
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "brief_templates"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_feedback_item_status":
{ Args: { "p_item_id": string,"p_status": Database["public"]['Enums']["feedback_status"] }; Returns: {
              "created_at": string,
"description": string,
"feedback_id": string,
"id": string,
"is_general": boolean,
"organisation_id": string,
"page_url": string | null,
"sort_order": number,
"status": Database["public"]['Enums']["feedback_status"],
"status_changed_at": string | null,
"status_changed_by": string | null,
"website_page_id": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "artwork_feedback_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_feedback_status":
{ Args: { "p_feedback_id": string,"p_status": Database["public"]['Enums']["feedback_status"] }; Returns: {
              "artwork_version_id": string,
"attachment_file_id": string | null,
"author_id": string,
"body": string | null,
"created_at": string,
"id": string,
"idempotency_key": string,
"kind": Database["public"]['Enums']["feedback_kind"],
"organisation_id": string,
"project_id": string,
"proof_package_id": string,
"status": Database["public"]['Enums']["feedback_status"],
"status_changed_at": string | null,
"status_changed_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "artwork_feedback"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_file_visibility":
{ Args: { "p_client_visible": boolean,"p_file_id": string }; Returns: {
              "brand_profile_id": string | null,
"bucket": string,
"category": Database["public"]['Enums']["file_category"],
"client_visible": boolean,
"created_at": string,
"deleted_at": string | null,
"id": string,
"job_request_id": string | null,
"message_id": string | null,
"mime_type": string | null,
"object_path": string,
"organisation_id": string,
"original_filename": string,
"project_id": string | null,
"released_at": string | null,
"scan_attempts": number,
"scan_error": string | null,
"scan_locked_at": string | null,
"scan_status": Database["public"]['Enums']["scan_status"],
"scanned_at": string | null,
"sha256": string | null,
"size_bytes": number,
"status": Database["public"]['Enums']["file_status"],
"upload_completed_at": string | null,
"uploaded_by": string,
"visibility_changed_at": string | null,
"visibility_changed_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "project_files"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_launch_check":
{ Args: { "p_check_id": string,"p_done": boolean,"p_notes"?: string }; Returns: {
              "done_at": string | null,
"done_by": string | null,
"id": string,
"is_done": boolean,
"label": string,
"notes": string | null,
"organisation_id": string,
"proof_package_id": string,
"sort_order": number
            }
                          SetofOptions: {
        from: "*"
        to: "website_launch_checks"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_launch_status":
{ Args: { "p_live_url"?: string,"p_package_id": string,"p_status": Database["public"]['Enums']["website_launch_status"] }; Returns: {
              "client_checklist_template_id": string | null,
"concept_allow_changes": boolean,
"concept_allow_multiple": boolean,
"concept_allow_none": boolean,
"concept_allow_ranking": boolean,
"concept_closed_at": string | null,
"concept_final_restricted": boolean,
"concept_publish_key": string | null,
"concept_published_at": string | null,
"created_at": string,
"created_by": string,
"current_version_id": string | null,
"description": string | null,
"developed_from_concept_id": string | null,
"id": string,
"internal_checklist_template_id": string | null,
"launch_status": Database["public"]['Enums']["website_launch_status"],
"launched_at": string | null,
"launched_by": string | null,
"live_url": string | null,
"organisation_id": string,
"project_id": string,
"proof_type": Database["public"]['Enums']["proof_type"],
"ready_for_launch_at": string | null,
"ready_for_launch_by": string | null,
"reminder_steps": (number)[] | null,
"reminders_paused": boolean,
"selected_response_id": string | null,
"staging_credential_secret_id": string | null,
"staging_origin": string | null,
"status": Database["public"]['Enums']["proof_status"],
"title": string,
"updated_at": string,
"website_name": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "proof_packages"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_organisation_reminders":
{ Args: { "p_enabled": boolean,"p_organisation_id": string,"p_steps": (number)[] }; Returns: undefined
                           },
"set_proof_reminders":
{ Args: { "p_package_id": string,"p_paused": boolean,"p_steps"?: (number)[] }; Returns: undefined
                           },
"set_request_brief_template":
{ Args: { "p_job_request_id": string,"p_template_id": string }; Returns: string
                           },
"set_staging_credentials":
{ Args: { "p_package_id": string,"p_password": string,"p_username": string }; Returns: undefined
                           },
"set_storage_allowance":
{ Args: { "p_bytes": number }; Returns: undefined
                           },
"set_version_change_summary":
{ Args: { "p_summary": string,"p_version_id": string }; Returns: undefined
                           },
"storage_cleanup_candidates":
{ Args: Record<PropertyKey, never>; Returns: {
              "bucket": string,"bytes": number,"file_id": string,"filename": string,"object_path": string,"organisation_id": string,"organisation_name": string,"reason": string,"since": string
            }[]
                           },
"submit_artwork_feedback":
{ Args: { "p_body": string,"p_files"?: Json,"p_idempotency_key"?: string,"p_items"?: Json,"p_kind": Database["public"]['Enums']["feedback_kind"],"p_version_id": string }; Returns: {
              "artwork_version_id": string,
"attachment_file_id": string | null,
"author_id": string,
"body": string | null,
"created_at": string,
"id": string,
"idempotency_key": string,
"kind": Database["public"]['Enums']["feedback_kind"],
"organisation_id": string,
"project_id": string,
"proof_package_id": string,
"status": Database["public"]['Enums']["feedback_status"],
"status_changed_at": string | null,
"status_changed_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "artwork_feedback"
        isOneToOne: true
        isSetofReturn: false
      } },
"submit_concept_response":
{ Args: { "p_combination_note"?: string,"p_idempotency_key": string,"p_items": Json,"p_kind": string,"p_none_suitable"?: boolean,"p_package_id": string,"p_reason"?: string }; Returns: {
              "combination_note": string | null,
"created_at": string,
"id": string,
"idempotency_key": string,
"kind": string,
"none_suitable": boolean,
"organisation_id": string,
"project_id": string,
"proof_package_id": string,
"reason": string | null,
"submitted_by": string,
"supersedes_id": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "concept_responses"
        isOneToOne: true
        isSetofReturn: false
      } },
"submit_job_request":
{ Args: { "p_job_request_id": string }; Returns: {
              "additional_notes": string | null,
"avoid_colours": string | null,
"brief_template_version_id": string | null,
"briefing_method": Database["public"]['Enums']["briefing_method"],
"category_id": string | null,
"created_at": string,
"decided_at": string | null,
"decision_note": string | null,
"deliverables": string | null,
"description": string | null,
"desired_feeling": string | null,
"dislikes": string | null,
"duplicated_from_project_id": string | null,
"duplicated_from_request_id": string | null,
"id": string,
"idempotency_key": string,
"intended_use": string | null,
"organisation_id": string,
"preferred_colours": string | null,
"preferred_deadline": string | null,
"project_id": string | null,
"review_keys": (string)[],
"reviewed_by": string | null,
"status": Database["public"]['Enums']["job_request_status"],
"style_keywords": string | null,
"submitted_at": string | null,
"submitted_by": string,
"submitted_snapshot": Json | null,
"title": string,
"typography_aesthetic": string | null,
"updated_at": string,
"work_type": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "job_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"submit_moodboard_changes":
{ Args: { "p_moodboard_id": string,"p_summary"?: string }; Returns: string
                           },
"take_storage_snapshot":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"update_onboarding_task":
{ Args: { "p_brand_asset_id"?: string,"p_note"?: string,"p_status": string,"p_task_id": string }; Returns: {
              "brand_asset_id": string | null,
"brand_section": Database["public"]['Enums']["brand_asset_section"] | null,
"completed_at": string | null,
"completed_by": string | null,
"help_text": string | null,
"id": string,
"kind": string,
"note": string | null,
"onboarding_id": string,
"organisation_id": string,
"required": boolean,
"sort_order": number,
"status": string,
"title": string
            }
                          SetofOptions: {
        from: "*"
        to: "organisation_onboarding_tasks"
        isOneToOne: true
        isSetofReturn: false
      } }
          }
          Enums: {
            "account_status": "active"|"deactivated","approval_channel": "portal"|"email"|"phone"|"in_person"|"other","approval_type": "client"|"internal"|"client_recorded","artwork_version_status": "draft"|"published"|"superseded"|"withdrawn","brand_asset_section": "logo"|"guideline"|"imagery"|"approved_creative"|"font"|"other","brand_asset_status": "pending_verification"|"approved"|"archived","brand_message_kind": "tagline"|"description"|"tone"|"key_message"|"preferred_language"|"avoid_terms","brief_field_type": "short_text"|"long_text"|"number"|"date"|"dropdown"|"multiple_choice"|"checkbox"|"url"|"file_upload"|"colour"|"heading"|"explanation","brief_template_status": "draft"|"published"|"archived","briefing_method": "written"|"moodboard"|"both","delivery_status": "sent"|"failed","feedback_file_kind": "annotated_pdf"|"supporting","feedback_kind": "comment"|"change_request","feedback_status": "submitted"|"acknowledged"|"in_progress"|"resolved"|"superseded","file_category": "source"|"request_attachment"|"feedback"|"message_attachment"|"proof"|"deliverable"|"working_file"|"client_document"|"moodboard_image"|"brand_asset","file_status": "pending_upload"|"quarantined"|"available"|"rejected"|"deleted","job_request_status": "draft"|"submitted"|"under_review"|"awaiting_information"|"accepted"|"declined"|"withdrawn","moodboard_item_type": "uploaded_image"|"external_link","moodboard_status": "draft"|"submitted"|"archived","org_role": "client_manager"|"client_contributor","organisation_status": "active"|"archived","outbox_status": "pending"|"processing"|"sent"|"failed"|"dead","project_priority": "low"|"normal"|"high"|"urgent","project_status": "new_request"|"awaiting_information"|"accepted"|"awaiting_review"|"in_progress"|"awaiting_client_review"|"changes_requested"|"awaiting_final_approval"|"approved"|"completed"|"on_hold"|"declined"|"archived","proof_status": "draft"|"awaiting_client_review"|"changes_requested"|"approved"|"archived"|"direction_selected","proof_type": "artwork"|"website_preview"|"concept_selection","request_update_kind": "info_request"|"client_reply"|"decision"|"moodboard_revision","scan_status": "pending"|"clean"|"infected"|"error","version_review_status": "not_published"|"awaiting_review"|"changes_requested"|"approved","website_launch_status": "not_ready"|"ready_for_launch"|"launched"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "account_status": ["active", "deactivated"],"approval_channel": ["portal", "email", "phone", "in_person", "other"],"approval_type": ["client", "internal", "client_recorded"],"artwork_version_status": ["draft", "published", "superseded", "withdrawn"],"brand_asset_section": ["logo", "guideline", "imagery", "approved_creative", "font", "other"],"brand_asset_status": ["pending_verification", "approved", "archived"],"brand_message_kind": ["tagline", "description", "tone", "key_message", "preferred_language", "avoid_terms"],"brief_field_type": ["short_text", "long_text", "number", "date", "dropdown", "multiple_choice", "checkbox", "url", "file_upload", "colour", "heading", "explanation"],"brief_template_status": ["draft", "published", "archived"],"briefing_method": ["written", "moodboard", "both"],"delivery_status": ["sent", "failed"],"feedback_file_kind": ["annotated_pdf", "supporting"],"feedback_kind": ["comment", "change_request"],"feedback_status": ["submitted", "acknowledged", "in_progress", "resolved", "superseded"],"file_category": ["source", "request_attachment", "feedback", "message_attachment", "proof", "deliverable", "working_file", "client_document", "moodboard_image", "brand_asset"],"file_status": ["pending_upload", "quarantined", "available", "rejected", "deleted"],"job_request_status": ["draft", "submitted", "under_review", "awaiting_information", "accepted", "declined", "withdrawn"],"moodboard_item_type": ["uploaded_image", "external_link"],"moodboard_status": ["draft", "submitted", "archived"],"org_role": ["client_manager", "client_contributor"],"organisation_status": ["active", "archived"],"outbox_status": ["pending", "processing", "sent", "failed", "dead"],"project_priority": ["low", "normal", "high", "urgent"],"project_status": ["new_request", "awaiting_information", "accepted", "awaiting_review", "in_progress", "awaiting_client_review", "changes_requested", "awaiting_final_approval", "approved", "completed", "on_hold", "declined", "archived"],"proof_status": ["draft", "awaiting_client_review", "changes_requested", "approved", "archived", "direction_selected"],"proof_type": ["artwork", "website_preview", "concept_selection"],"request_update_kind": ["info_request", "client_reply", "decision", "moodboard_revision"],"scan_status": ["pending", "clean", "infected", "error"],"version_review_status": ["not_published", "awaiting_review", "changes_requested", "approved"],"website_launch_status": ["not_ready", "ready_for_launch", "launched"]
          }
        }
} as const

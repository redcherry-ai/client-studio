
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
                },"approval_declarations": {
                  Row: {
                    "body": string,"created_at": string,"is_current": boolean,"version": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"is_current"?: boolean,"version": string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"is_current"?: boolean,"version"?: string
                  }
                  Relationships: [
                    
                  ]
                },"artwork_approval_permissions": {
                  Row: {
                    "granted_at": string,"granted_by": string,"id": string,"organisation_id": string,"project_id": string | null,"revoke_reason": string | null,"revoked_at": string | null,"revoked_by": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "granted_at"?: string,"granted_by"?: string,"id"?: string,"organisation_id": string,"project_id"?: string | null,"revoke_reason"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"user_id": string
                  }
                  Update: {
                    "granted_at"?: string,"granted_by"?: string,"id"?: string,"organisation_id"?: string,"project_id"?: string | null,"revoke_reason"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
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
                    "approved_at": string,"approver_id": string | null,"artwork_filename": string,"artwork_sha256": string | null,"artwork_version_id": string,"channel": Database["public"]['Enums']["approval_channel"],"client_contact_name": string | null,"client_contact_user_id": string | null,"declaration_text": string,"declaration_version": string,"evidence_file_id": string | null,"evidence_notes": string | null,"id": string,"idempotency_key": string,"organisation_id": string,"permission_id": string | null,"project_id": string,"project_title": string,"received_at": string | null,"recorded_by": string | null,"version_number": number
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_at"?: string,"approver_id"?: string | null,"artwork_filename": string,"artwork_sha256"?: string | null,"artwork_version_id": string,"channel"?: Database["public"]['Enums']["approval_channel"],"client_contact_name"?: string | null,"client_contact_user_id"?: string | null,"declaration_text": string,"declaration_version": string,"evidence_file_id"?: string | null,"evidence_notes"?: string | null,"id"?: string,"idempotency_key": string,"organisation_id": string,"permission_id"?: string | null,"project_id": string,"project_title": string,"received_at"?: string | null,"recorded_by"?: string | null,"version_number": number
                  }
                  Update: {
                    "approved_at"?: string,"approver_id"?: string | null,"artwork_filename"?: string,"artwork_sha256"?: string | null,"artwork_version_id"?: string,"channel"?: Database["public"]['Enums']["approval_channel"],"client_contact_name"?: string | null,"client_contact_user_id"?: string | null,"declaration_text"?: string,"declaration_version"?: string,"evidence_file_id"?: string | null,"evidence_notes"?: string | null,"id"?: string,"idempotency_key"?: string,"organisation_id"?: string,"permission_id"?: string | null,"project_id"?: string,"project_title"?: string,"received_at"?: string | null,"recorded_by"?: string | null,"version_number"?: number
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
                    "artwork_version_id": string,"attachment_file_id": string | null,"author_id": string,"body": string | null,"created_at": string,"id": string,"idempotency_key": string,"kind": Database["public"]['Enums']["feedback_kind"],"organisation_id": string,"project_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "artwork_version_id": string,"attachment_file_id"?: string | null,"author_id"?: string,"body"?: string | null,"created_at"?: string,"id"?: string,"idempotency_key": string,"kind": Database["public"]['Enums']["feedback_kind"],"organisation_id": string,"project_id": string
                  }
                  Update: {
                    "artwork_version_id"?: string,"attachment_file_id"?: string | null,"author_id"?: string,"body"?: string | null,"created_at"?: string,"id"?: string,"idempotency_key"?: string,"kind"?: Database["public"]['Enums']["feedback_kind"],"organisation_id"?: string,"project_id"?: string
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
      foreignKeyName: "artwork_feedback_project_id_organisation_id_fkey"
      columns: ["project_id","organisation_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id","organisation_id"]
    }
                  ]
                },"artwork_versions": {
                  Row: {
                    "created_at": string,"created_by": string,"file_id": string,"id": string,"notes": string | null,"organisation_id": string,"project_id": string,"published_at": string | null,"published_by": string | null,"status": Database["public"]['Enums']["artwork_version_status"],"superseded_at": string | null,"version_number": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string,"file_id": string,"id"?: string,"notes"?: string | null,"organisation_id": string,"project_id": string,"published_at"?: string | null,"published_by"?: string | null,"status"?: Database["public"]['Enums']["artwork_version_status"],"superseded_at"?: string | null,"version_number": number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"file_id"?: string,"id"?: string,"notes"?: string | null,"organisation_id"?: string,"project_id"?: string,"published_at"?: string | null,"published_by"?: string | null,"status"?: Database["public"]['Enums']["artwork_version_status"],"superseded_at"?: string | null,"version_number"?: number
                  }
                  Relationships: [
                    {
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
                },"job_requests": {
                  Row: {
                    "created_at": string,"deliverables": string | null,"description": string | null,"id": string,"idempotency_key": string,"organisation_id": string,"preferred_deadline": string | null,"project_id": string | null,"status": Database["public"]['Enums']["job_request_status"],"submitted_at": string | null,"submitted_by": string,"title": string,"updated_at": string,"work_type": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deliverables"?: string | null,"description"?: string | null,"id"?: string,"idempotency_key": string,"organisation_id": string,"preferred_deadline"?: string | null,"project_id"?: string | null,"status"?: Database["public"]['Enums']["job_request_status"],"submitted_at"?: string | null,"submitted_by"?: string,"title": string,"updated_at"?: string,"work_type"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"deliverables"?: string | null,"description"?: string | null,"id"?: string,"idempotency_key"?: string,"organisation_id"?: string,"preferred_deadline"?: string | null,"project_id"?: string | null,"status"?: Database["public"]['Enums']["job_request_status"],"submitted_at"?: string | null,"submitted_by"?: string,"title"?: string,"updated_at"?: string,"work_type"?: string | null
                  }
                  Relationships: [
                    {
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
      foreignKeyName: "job_requests_submitted_by_fkey"
      columns: ["submitted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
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
                },"organisations": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"name": string,"slug": string,"status": Database["public"]['Enums']["organisation_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"slug": string,"status"?: Database["public"]['Enums']["organisation_status"],"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"slug"?: string,"status"?: Database["public"]['Enums']["organisation_status"],"updated_at"?: string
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
                },"profiles": {
                  Row: {
                    "created_at": string,"deactivated_at": string | null,"deactivated_by": string | null,"email": string,"full_name": string | null,"id": string,"is_admin": boolean,"phone": string | null,"status": Database["public"]['Enums']["account_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deactivated_at"?: string | null,"deactivated_by"?: string | null,"email": string,"full_name"?: string | null,"id": string,"is_admin"?: boolean,"phone"?: string | null,"status"?: Database["public"]['Enums']["account_status"],"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"deactivated_at"?: string | null,"deactivated_by"?: string | null,"email"?: string,"full_name"?: string | null,"id"?: string,"is_admin"?: boolean,"phone"?: string | null,"status"?: Database["public"]['Enums']["account_status"],"updated_at"?: string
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
                },"project_files": {
                  Row: {
                    "bucket": string,"category": Database["public"]['Enums']["file_category"],"client_visible": boolean,"created_at": string,"deleted_at": string | null,"id": string,"job_request_id": string | null,"message_id": string | null,"mime_type": string | null,"object_path": string,"organisation_id": string,"original_filename": string,"project_id": string | null,"released_at": string | null,"scan_status": Database["public"]['Enums']["scan_status"],"scanned_at": string | null,"sha256": string | null,"size_bytes": number,"status": Database["public"]['Enums']["file_status"],"uploaded_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bucket": string,"category": Database["public"]['Enums']["file_category"],"client_visible"?: boolean,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"job_request_id"?: string | null,"message_id"?: string | null,"mime_type"?: string | null,"object_path": string,"organisation_id": string,"original_filename": string,"project_id"?: string | null,"released_at"?: string | null,"scan_status"?: Database["public"]['Enums']["scan_status"],"scanned_at"?: string | null,"sha256"?: string | null,"size_bytes": number,"status"?: Database["public"]['Enums']["file_status"],"uploaded_by"?: string
                  }
                  Update: {
                    "bucket"?: string,"category"?: Database["public"]['Enums']["file_category"],"client_visible"?: boolean,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"job_request_id"?: string | null,"message_id"?: string | null,"mime_type"?: string | null,"object_path"?: string,"organisation_id"?: string,"original_filename"?: string,"project_id"?: string | null,"released_at"?: string | null,"scan_status"?: Database["public"]['Enums']["scan_status"],"scanned_at"?: string | null,"sha256"?: string | null,"size_bytes"?: number,"status"?: Database["public"]['Enums']["file_status"],"uploaded_by"?: string
                  }
                  Relationships: [
                    {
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
                },"projects": {
                  Row: {
                    "assigned_admin_id": string | null,"created_at": string,"created_by": string | null,"creative_brief": string | null,"deadline": string | null,"description": string | null,"id": string,"organisation_id": string,"reference": string,"status": Database["public"]['Enums']["project_status"],"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_admin_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"creative_brief"?: string | null,"deadline"?: string | null,"description"?: string | null,"id"?: string,"organisation_id": string,"reference"?: string,"status"?: Database["public"]['Enums']["project_status"],"title": string,"updated_at"?: string
                  }
                  Update: {
                    "assigned_admin_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"creative_brief"?: string | null,"deadline"?: string | null,"description"?: string | null,"id"?: string,"organisation_id"?: string,"reference"?: string,"status"?: Database["public"]['Enums']["project_status"],"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "projects_assigned_admin_id_fkey"
      columns: ["assigned_admin_id"]
isOneToOne: false
      referencedRelation: "profiles"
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
"allowed_upload_extensions_check":
{ Args: { "p_filenames": (string)[] }; Returns: {
              "allowed": boolean,"filename": string
            }[]
                           },
"approve_artwork":
{ Args: { "p_artwork_version_id": string,"p_confirmed": boolean,"p_declaration_version": string,"p_idempotency_key": string }; Returns: {
              "approved_at": string,
"approver_id": string | null,
"artwork_filename": string,
"artwork_sha256": string | null,
"artwork_version_id": string,
"channel": Database["public"]['Enums']["approval_channel"],
"client_contact_name": string | null,
"client_contact_user_id": string | null,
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
"received_at": string | null,
"recorded_by": string | null,
"version_number": number
            }
                          SetofOptions: {
        from: "*"
        to: "artwork_approvals"
        isOneToOne: true
        isSetofReturn: false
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
"complete_notification":
{ Args: { "p_error"?: string,"p_id": string,"p_provider": string,"p_provider_message_id"?: string,"p_success": boolean }; Returns: undefined
                           },
"get_invitation_by_token":
{ Args: { "p_token": string }; Returns: {
              "account_exists": boolean,"email": string,"expires_at": string,"invitation_id": string,"organisation_name": string,"role": Database["public"]['Enums']["org_role"],"state": string
            }[]
                           },
"mint_invitation_token":
{ Args: { "p_invitation_id": string,"p_token_hash": string }; Returns: {
              "email": string,"expires_at": string,"organisation_name": string,"role": Database["public"]['Enums']["org_role"]
            }[]
                           },
"record_artwork_approval":
{ Args: { "p_artwork_version_id": string,"p_channel": Database["public"]['Enums']["approval_channel"],"p_client_contact_name": string,"p_client_contact_user_id"?: string,"p_evidence_notes": string,"p_idempotency_key": string,"p_received_at": string }; Returns: {
              "approved_at": string,
"approver_id": string | null,
"artwork_filename": string,
"artwork_sha256": string | null,
"artwork_version_id": string,
"channel": Database["public"]['Enums']["approval_channel"],
"client_contact_name": string | null,
"client_contact_user_id": string | null,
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
"received_at": string | null,
"recorded_by": string | null,
"version_number": number
            }
                          SetofOptions: {
        from: "*"
        to: "artwork_approvals"
        isOneToOne: true
        isSetofReturn: false
      } },
"resend_invitation":
{ Args: { "p_invitation_id": string }; Returns: undefined
                           },
"retry_notification":
{ Args: { "p_id": string }; Returns: undefined
                           }
          }
          Enums: {
            "account_status": "active"|"deactivated","approval_channel": "portal"|"email"|"phone"|"in_person"|"other","artwork_version_status": "draft"|"published"|"superseded"|"withdrawn","delivery_status": "sent"|"failed","feedback_kind": "comment"|"change_request","file_category": "source"|"request_attachment"|"feedback"|"message_attachment"|"proof"|"deliverable","file_status": "pending_upload"|"quarantined"|"available"|"rejected"|"deleted","job_request_status": "draft"|"submitted"|"under_review"|"converted"|"declined"|"withdrawn","org_role": "client_manager"|"client_contributor","organisation_status": "active"|"archived","outbox_status": "pending"|"processing"|"sent"|"failed"|"dead","project_status": "new_request"|"awaiting_review"|"in_progress"|"awaiting_client_feedback"|"changes_requested"|"awaiting_final_approval"|"approved"|"completed"|"archived","scan_status": "pending"|"clean"|"infected"|"error"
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
            "account_status": ["active", "deactivated"],"approval_channel": ["portal", "email", "phone", "in_person", "other"],"artwork_version_status": ["draft", "published", "superseded", "withdrawn"],"delivery_status": ["sent", "failed"],"feedback_kind": ["comment", "change_request"],"file_category": ["source", "request_attachment", "feedback", "message_attachment", "proof", "deliverable"],"file_status": ["pending_upload", "quarantined", "available", "rejected", "deleted"],"job_request_status": ["draft", "submitted", "under_review", "converted", "declined", "withdrawn"],"org_role": ["client_manager", "client_contributor"],"organisation_status": ["active", "archived"],"outbox_status": ["pending", "processing", "sent", "failed", "dead"],"project_status": ["new_request", "awaiting_review", "in_progress", "awaiting_client_feedback", "changes_requested", "awaiting_final_approval", "approved", "completed", "archived"],"scan_status": ["pending", "clean", "infected", "error"]
          }
        }
} as const

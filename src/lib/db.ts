/**
 * Supabase database types.
 *
 * Regenerate after any migration:
 *   supabase gen types typescript --project-id zfqiaccclqtbfdupqmnn
 * (or via the Supabase MCP `generate_typescript_types` tool)
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          email: string | null;
          full_name: string | null;
          target_titles: string[];
          seniority: Database['public']['Enums']['seniority_level'][];
          industries: string[];
          locations: string[];
          remote_modes: Database['public']['Enums']['remote_mode'][];
          min_salary: number | null;
          salary_currency: string;
          company_sizes: Database['public']['Enums']['company_size'][];
          dealbreakers: Database['public']['Enums']['dealbreaker'][];
          onboarding_completed_at: string | null;
          salary_floor: number | null;
          salary_floor_enabled: boolean;
          intent: Database['public']['Enums']['search_intent'] | null;
          unlisted_pay: Database['public']['Enums']['unlisted_pay'];
          resume_sourced: string[];
          onboarding_step: number;
          /** User corrections to the parsed resume signal. See signal-merge. */
          resume_overrides: Json;
          is_admin: boolean;
          /** Id of the last privacy-policy change notice dismissed. See PRIVACY_NOTICE. */
          privacy_notice_seen: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email?: string | null;
          full_name?: string | null;
          target_titles?: string[];
          seniority?: Database['public']['Enums']['seniority_level'][];
          industries?: string[];
          locations?: string[];
          remote_modes?: Database['public']['Enums']['remote_mode'][];
          min_salary?: number | null;
          salary_currency?: string;
          company_sizes?: Database['public']['Enums']['company_size'][];
          dealbreakers?: Database['public']['Enums']['dealbreaker'][];
          onboarding_completed_at?: string | null;
          salary_floor?: number | null;
          salary_floor_enabled?: boolean;
          intent?: Database['public']['Enums']['search_intent'] | null;
          unlisted_pay?: Database['public']['Enums']['unlisted_pay'];
          resume_sourced?: string[];
          onboarding_step?: number;
          resume_overrides?: Json;
          privacy_notice_seen?: string | null;
          // is_admin is intentionally omitted from Insert: a DB trigger blocks
          // non-service roles from setting it (see migration 20260816000700).
        };
        Update: Partial<Database['public']['Tables']['profiles']['Insert']>;
        Relationships: [];
      };
      resumes: {
        Row: {
          id: string;
          user_id: string;
          file_path: string;
          file_name: string | null;
          mime_type: string | null;
          raw_text: string | null;
          parsed: Json;
          parse_status: string;
          parse_error: string | null;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          file_path: string;
          file_name?: string | null;
          mime_type?: string | null;
          raw_text?: string | null;
          parsed?: Json;
          parse_status?: string;
          parse_error?: string | null;
          is_active?: boolean;
        };
        Update: Partial<Database['public']['Tables']['resumes']['Insert']>;
        Relationships: [];
      };
      job_sources: {
        Row: {
          id: string;
          // null user_id = system-owned global source (discovery, WORKER-SPEC §4a)
          user_id: string | null;
          name: string;
          type: Database['public']['Enums']['job_source_type'];
          config: Json;
          active: boolean;
          last_run_at: string | null;
          last_run_status: string | null;
          last_run_message: string | null;
          last_run_job_count: number | null;
          /** Board-scoped closing (docs/INGEST-PLAN.md, migration 20260926000400). */
          last_success_at: string | null;
          last_listed_count: number | null;
          fail_streak: number;
          first_error_at: string | null;
          next_due_at: string | null;
          close_held_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string | null;
          name: string;
          type: Database['public']['Enums']['job_source_type'];
          config?: Json;
          active?: boolean;
          last_run_at?: string | null;
          last_run_status?: string | null;
          last_run_message?: string | null;
          last_run_job_count?: number | null;
          last_success_at?: string | null;
          last_listed_count?: number | null;
          fail_streak?: number;
          first_error_at?: string | null;
          next_due_at?: string | null;
          close_held_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['job_sources']['Insert']>;
        Relationships: [];
      };
      jobs: {
        Row: {
          id: string;
          fingerprint: string;
          source_type: Database['public']['Enums']['job_source_type'];
          source_name: string | null;
          external_id: string | null;
          title: string;
          company: string;
          /** The employer, when the source resolves to one. Null for aggregators. */
          company_id: string | null;
          synopsis: string | null;
          requirements: Json | null;
          location: string | null;
          remote_mode: Database['public']['Enums']['remote_mode'] | null;
          salary_min: number | null;
          salary_max: number | null;
          salary_currency: string | null;
          salary_period: Database['public']['Enums']['salary_period'];
          description: string | null;
          url: string;
          posted_at: string | null;
          first_seen_at: string;
          last_seen_at: string | null;
          is_open: boolean;
          dealbreaker_flags: Database['public']['Enums']['dealbreaker'][];
          education_level: Database['public']['Enums']['education_level'] | null;
          education_equivalent_ok: boolean;
          years_experience_min: number | null;
          seniority_level: Database['public']['Enums']['seniority_level'] | null;
          sponsorship: Database['public']['Enums']['sponsorship'];
          travel_required: boolean;
          employment_type: Database['public']['Enums']['employment_type'];
        };
        Insert: {
          id?: string;
          fingerprint: string;
          source_type: Database['public']['Enums']['job_source_type'];
          source_name?: string | null;
          external_id?: string | null;
          title: string;
          company: string;
          company_id?: string | null;
          synopsis?: string | null;
          requirements?: Json | null;
          location?: string | null;
          remote_mode?: Database['public']['Enums']['remote_mode'] | null;
          salary_min?: number | null;
          salary_max?: number | null;
          salary_currency?: string | null;
          salary_period?: Database['public']['Enums']['salary_period'];
          description?: string | null;
          url: string;
          posted_at?: string | null;
          first_seen_at?: string;
          last_seen_at?: string | null;
          is_open?: boolean;
          dealbreaker_flags?: Database['public']['Enums']['dealbreaker'][];
          education_level?: Database['public']['Enums']['education_level'] | null;
          education_equivalent_ok?: boolean;
          years_experience_min?: number | null;
          seniority_level?: Database['public']['Enums']['seniority_level'] | null;
          sponsorship?: Database['public']['Enums']['sponsorship'];
          travel_required?: boolean;
          employment_type?: Database['public']['Enums']['employment_type'];
        };
        Update: Partial<Database['public']['Tables']['jobs']['Insert']>;
        Relationships: [];
      };
      job_matches: {
        Row: {
          id: string;
          user_id: string;
          job_id: string;
          score: number;
          reasoning: string | null;
          signals: Json;
          scored_by: Database['public']['Enums']['score_source'];
          model: string | null;
          scored_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          job_id: string;
          score: number;
          reasoning?: string | null;
          signals?: Json;
          scored_by?: Database['public']['Enums']['score_source'];
          model?: string | null;
          scored_at?: string;
        };
        Update: Partial<Database['public']['Tables']['job_matches']['Insert']>;
        Relationships: [];
      };
      decisions: {
        Row: {
          id: string;
          user_id: string;
          job_id: string;
          action: Database['public']['Enums']['decision_action'];
          reason_tags: string[];
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          job_id: string;
          action: Database['public']['Enums']['decision_action'];
          reason_tags?: string[];
          notes?: string | null;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['decisions']['Insert']>;
        Relationships: [];
      };
      applications: {
        Row: {
          id: string;
          user_id: string;
          job_id: string | null;
          stage: Database['public']['Enums']['application_stage'];
          next_action_date: string | null;
          next_action_note: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          job_id?: string | null;
          stage?: Database['public']['Enums']['application_stage'];
          next_action_date?: string | null;
          next_action_note?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['applications']['Insert']>;
        Relationships: [];
      };
      application_events: {
        Row: {
          id: string;
          user_id: string;
          application_id: string;
          from_stage: Database['public']['Enums']['application_stage'] | null;
          to_stage: Database['public']['Enums']['application_stage'];
          changed_at: string;
        };
        // Written only by the `applications_stage_event` trigger; the table
        // grants no insert to `authenticated`. Typed for completeness.
        Insert: {
          id?: string;
          user_id: string;
          application_id: string;
          from_stage?: Database['public']['Enums']['application_stage'] | null;
          to_stage: Database['public']['Enums']['application_stage'];
          changed_at?: string;
        };
        Update: Partial<Database['public']['Tables']['application_events']['Insert']>;
        Relationships: [];
      };
      contacts: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          company: string | null;
          role: string | null;
          email: string | null;
          linkedin: string | null;
          status: string | null;
          goal: string | null;
          follow_up_date: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          company?: string | null;
          role?: string | null;
          email?: string | null;
          linkedin?: string | null;
          status?: string | null;
          goal?: string | null;
          follow_up_date?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['contacts']['Insert']>;
        Relationships: [];
      };
      contact_interactions: {
        Row: {
          id: string;
          user_id: string;
          contact_id: string;
          kind: string | null;
          occurred_on: string;
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          contact_id: string;
          kind?: string | null;
          occurred_on?: string;
          note?: string | null;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['contact_interactions']['Insert']>;
        Relationships: [];
      };
      scoring_weights: {
        Row: {
          user_id: string;
          weights: Json;
          token_affinities: Json;
          decision_count: number;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          weights?: Json;
          token_affinities?: Json;
          decision_count?: number;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['scoring_weights']['Insert']>;
        Relationships: [];
      };
      requirement_verdicts: {
        Row: {
          user_id: string;
          job_id: string;
          resume_id: string;
          verdicts: Json;
          model: string | null;
          created_at: string;
        };
        Insert: {
          user_id: string;
          job_id: string;
          resume_id: string;
          verdicts?: Json;
          model?: string | null;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['requirement_verdicts']['Insert']>;
        Relationships: [];
      };
      coach_sessions: {
        Row: {
          id: string;
          user_id: string;
          job_id: string | null;
          application_id: string | null;
          mode: string;
          kind: string;
          status: string;
          plan: Json;
          feedback: Json | null;
          next_audio_cache: Json | null;
          turn_count: number;
          started_at: string;
          completed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          job_id?: string | null;
          application_id?: string | null;
          mode: string;
          kind?: string;
          status?: string;
          plan?: Json;
          feedback?: Json | null;
          next_audio_cache?: Json | null;
          turn_count?: number;
          started_at?: string;
          completed_at?: string | null;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['coach_sessions']['Insert']>;
        Relationships: [];
      };
      coach_turns: {
        Row: {
          id: string;
          session_id: string;
          user_id: string;
          idx: number;
          role: string;
          kind: string;
          question_id: string | null;
          text: string;
          duration_ms: number | null;
          latency_ms: number | null;
          perceived_ms: number | null;
          classification: Json | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          session_id: string;
          user_id: string;
          idx: number;
          role: string;
          kind: string;
          question_id?: string | null;
          text: string;
          duration_ms?: number | null;
          latency_ms?: number | null;
          perceived_ms?: number | null;
          classification?: Json | null;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['coach_turns']['Insert']>;
        Relationships: [];
      };
      coach_stories: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          body: string;
          competency: string | null;
          tags: string[];
          source_turn_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          body: string;
          competency?: string | null;
          tags?: string[];
          source_turn_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['coach_stories']['Insert']>;
        Relationships: [];
      };
      entitlement_usage: {
        Row: {
          user_id: string;
          key: string;
          period_key: string;
          used: number;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          key: string;
          period_key: string;
          used?: number;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['entitlement_usage']['Insert']>;
        Relationships: [];
      };
      extension_tokens: {
        Row: {
          id: string;
          user_id: string;
          token_hash: string;
          label: string;
          created_at: string;
          last_used_at: string | null;
          revoked_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          token_hash: string;
          label?: string;
          created_at?: string;
          last_used_at?: string | null;
          revoked_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['extension_tokens']['Insert']>;
        Relationships: [];
      };
      companies: {
        Row: {
          id: string;
          name: string;
          name_normalized: string;
          domain: string | null;
          ats_platform: Database['public']['Enums']['ats_platform'] | null;
          ats_slug: string | null;
          resolution_status: Database['public']['Enums']['company_resolution_status'];
          review_status: Database['public']['Enums']['company_review_status'];
          job_source_id: string | null;
          priority: number;
          last_checked_at: string | null;
          created_at: string;
          discovered_via: Database['public']['Enums']['company_discovery_source'] | null;
          display_name: string | null;
        };
        Insert: {
          id?: string;
          name: string;
          name_normalized: string;
          domain?: string | null;
          ats_platform?: Database['public']['Enums']['ats_platform'] | null;
          ats_slug?: string | null;
          resolution_status?: Database['public']['Enums']['company_resolution_status'];
          review_status?: Database['public']['Enums']['company_review_status'];
          job_source_id?: string | null;
          priority?: number;
          last_checked_at?: string | null;
          discovered_via?: Database['public']['Enums']['company_discovery_source'] | null;
          display_name?: string | null;
        };
        Update: Partial<Database['public']['Tables']['companies']['Insert']>;
        Relationships: [];
      };
      dream_companies: {
        Row: {
          id: string;
          user_id: string;
          company_id: string | null;
          requested_name: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          company_id?: string | null;
          requested_name?: string | null;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['dream_companies']['Insert']>;
        Relationships: [];
      };
      documents: {
        Row: {
          id: string;
          user_id: string;
          job_id: string | null;
          source_resume_id: string | null;
          kind: 'resume' | 'cover_letter';
          status: 'draft' | 'final';
          title: string;
          content: Json;
          created_at: string;
          updated_at: string;
        };
        // Builder output only. The parse path reads `resumes` and must never
        // read this table — see the migration comment for why.
        Insert: {
          id?: string;
          user_id: string;
          job_id?: string | null;
          source_resume_id?: string | null;
          kind: 'resume' | 'cover_letter';
          status?: 'draft' | 'final';
          title?: string;
          content?: Json;
        };
        Update: Partial<Database['public']['Tables']['documents']['Insert']>;
        Relationships: [];
      };
      events: {
        Row: {
          id: number;
          user_id: string | null;
          anon_id: string | null;
          session_id: string;
          name: string;
          props: Json;
          occurred_at: string;
        };
        // Append-only: the table has no update or delete policy, so those
        // statements match zero rows rather than erroring. Retention runs as
        // the service role via `delete_expired_events`.
        Insert: {
          user_id?: string | null;
          anon_id?: string | null;
          session_id: string;
          name: string;
          props?: Json;
          occurred_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      application_profiles: {
        Row: {
          user_id: string;
          first_name: string | null;
          last_name: string | null;
          preferred_name: string | null;
          pronouns: string | null;
          email: string | null;
          phone: string | null;
          city: string | null;
          region: string | null;
          country: string | null;
          postal_code: string | null;
          linkedin_url: string | null;
          github_url: string | null;
          portfolio_url: string | null;
          website_url: string | null;
          work_authorized: boolean | null;
          needs_sponsorship: boolean | null;
          willing_to_relocate: boolean | null;
          eeo_decline: boolean;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          first_name?: string | null;
          last_name?: string | null;
          preferred_name?: string | null;
          pronouns?: string | null;
          email?: string | null;
          phone?: string | null;
          city?: string | null;
          region?: string | null;
          country?: string | null;
          postal_code?: string | null;
          linkedin_url?: string | null;
          github_url?: string | null;
          portfolio_url?: string | null;
          website_url?: string | null;
          work_authorized?: boolean | null;
          needs_sponsorship?: boolean | null;
          willing_to_relocate?: boolean | null;
          eeo_decline?: boolean;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['application_profiles']['Insert']>;
        Relationships: [];
      };
      extension_rate_limits: {
        Row: {
          user_id: string;
          bucket: 'capture' | 'tailor' | 'track' | 'read';
          window_start: string;
          hits: number;
        };
        Insert: {
          user_id: string;
          bucket: 'capture' | 'tailor' | 'track' | 'read';
          window_start: string;
          hits: number;
        };
        Update: Partial<Database['public']['Tables']['extension_rate_limits']['Insert']>;
        Relationships: [];
      };
      user_plans: {
        Row: {
          user_id: string;
          plan: 'beta' | 'pro' | 'lifetime';
          granted_at: string;
          note: string | null;
        };
        Insert: {
          user_id: string;
          plan: 'beta' | 'pro' | 'lifetime';
          granted_at?: string;
          note?: string | null;
        };
        Update: Partial<Database['public']['Tables']['user_plans']['Insert']>;
        Relationships: [];
      };
      board_candidates: {
        Row: {
          ats_platform: Database['public']['Enums']['ats_platform'];
          ats_slug: string;
          first_seen_at: string;
          captures: number;
        };
        Insert: {
          ats_platform: Database['public']['Enums']['ats_platform'];
          ats_slug: string;
          first_seen_at?: string;
          captures?: number;
        };
        Update: Partial<Database['public']['Tables']['board_candidates']['Insert']>;
        Relationships: [];
      };
      agency_block_list: {
        Row: {
          id: string;
          label: string;
          name_normalized: string;
          ats_slug: string | null;
          domain: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          label: string;
          name_normalized: string;
          ats_slug?: string | null;
          domain?: string | null;
        };
        Update: Partial<Database['public']['Tables']['agency_block_list']['Insert']>;
        Relationships: [];
      };
    };
    Views: {
      job_feed: {
        Row: {
          user_id: string | null;
          job_id: string | null;
          title: string | null;
          company: string | null;
          location: string | null;
          remote_mode: Database['public']['Enums']['remote_mode'] | null;
          salary_min: number | null;
          salary_max: number | null;
          salary_currency: string | null;
          description: string | null;
          url: string | null;
          source_type: Database['public']['Enums']['job_source_type'] | null;
          source_name: string | null;
          posted_at: string | null;
          first_seen_at: string | null;
          score: number | null;
          reasoning: string | null;
          signals: Json | null;
          scored_by: Database['public']['Enums']['score_source'] | null;
          scored_at: string | null;
          status: string | null;
          salary_period: Database['public']['Enums']['salary_period'] | null;
          company_id: string | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      search_companies: {
        Args: { q: string };
        Returns: { id: string; name: string; open_jobs: number; has_board: boolean }[];
      };
      my_dream_companies: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          company_id: string | null;
          name: string;
          requested_name: string | null;
          open_jobs: number;
          has_board: boolean;
          created_at: string;
        }[];
      };
      delete_expired_events: {
        Args: { p_retention_days?: number };
        Returns: number;
      };
      claim_llm_calls: {
        Args: { p_user_id: string; p_count: number; p_cap: number };
        Returns: number;
      };
      unscored_jobs_for_user: {
        Args: { p_user_id: string; p_title_terms: string[]; p_limit: number };
        Returns: Database['public']['Tables']['jobs']['Row'][];
      };
      unscored_jobs_matching_words: {
        Args: {
          p_user_id: string;
          p_word_groups: string[];
          p_rank_words: string[];
          p_exclude: string[];
          p_limit: number;
        };
        Returns: Database['public']['Tables']['jobs']['Row'][];
      };
      delete_my_account: {
        Args: Record<string, never>;
        Returns: undefined;
      };
      hit_extension_rate_limit: {
        Args: { p_user_id: string; p_bucket: string; p_limit: number; p_window_seconds: number };
        Returns: { allowed: boolean; retry_after: number }[];
      };
      touch_jobs: {
        Args: { p_fingerprints: string[]; p_company_id?: string | null };
        Returns: number;
      };
      close_board_unlisted: {
        Args: { p_source_id: string; p_fingerprints: string[]; p_dry_run?: boolean; p_max_close?: number };
        Returns: { open_owned: number; would_close: number; closed: number; held: boolean; remaining: number }[];
      };
      close_board_gone: {
        Args: { p_source_id: string; p_dry_run?: boolean; p_max_close?: number };
        Returns: { open_owned: number; closed: number; remaining: number }[];
      };
      reconcile_unowned_jobs_batch: {
        Args: {
          p_stale_days: number;
          p_batch: number;
          p_whole_board_types: Database['public']['Enums']['job_source_type'][];
        };
        Returns: number;
      };
      queue_board_candidate: {
        Args: { p_platform: Database['public']['Enums']['ats_platform']; p_slug: string };
        Returns: undefined;
      };
      claim_entitlement: {
        Args: {
          p_user_id: string;
          p_key: string;
          p_period_key: string;
          p_count: number;
          p_cap: number;
        };
        Returns: number;
      };
      onboarding_counts: {
        Args: {
          p_titles?: string[];
          p_locations?: string[];
          p_remote?: string[];
          p_dealbreakers?: string[];
          p_floor?: number | null;
          p_hide_unlisted?: boolean;
          p_target?: number | null;
          p_seniority?: string[];
        };
        Returns: {
          total: number;
          remote: number;
          disclosed: number;
          unlisted: number;
          at_target: number;
        }[];
      };
      ingest_jobs: {
        Args: { p_jobs: Json };
        Returns: number;
      };
      reconcile_open_jobs: {
        Args: { p_stale_days: number };
        Returns: number;
      };
      // Closes up to p_batch stale jobs per call; the worker loops on it.
      reconcile_open_jobs_batch: {
        Args: { p_stale_days: number; p_batch: number };
        Returns: number;
      };
    };
    Enums: {
      application_stage: 'saved' | 'applied' | 'interview' | 'offer' | 'closed';
      ats_platform:
        | 'greenhouse'
        | 'lever'
        | 'ashby'
        | 'smartrecruiters'
        | 'workable'
        | 'workday'
        | 'none';
      company_discovery_source: 'discover' | 'seed' | 'seed_list' | 'extension';
      company_resolution_status: 'pending' | 'resolved' | 'unreachable';
      company_review_status: 'allowed' | 'pending' | 'blocked';
      company_size: 'seed' | 'early' | 'growth' | 'midmarket' | 'large' | 'enterprise';
      // Onboarding: stored as text with CHECK constraints (see migration
      // 20260820000300), not Postgres enums — typed as unions here so the app
      // still can't write a value the constraint would reject.
      // Deterministic job facts (migration 20260821000100). Stored as text with
      // CHECK constraints, typed as unions so the app can't write a value the
      // constraint would reject.
      education_level: 'associates' | 'bachelors' | 'masters' | 'phd';
      salary_period: 'year' | 'month' | 'week' | 'day' | 'hour';
      sponsorship: 'offered' | 'not_offered' | 'unstated';
      employment_type: 'full_time' | 'contract' | 'internship' | 'unstated';
      search_intent: 'looking' | 'applying' | 'interviewing' | 'urgent';
      unlisted_pay: 'flag' | 'lower' | 'hide';
      dealbreaker:
        | 'travel'
        | 'on_call'
        | 'onsite_required'
        | 'no_sponsorship'
        | 'contract_only'
        | 'security_clearance'
        | 'unpaid_equity_only';
      decision_action: 'approve' | 'deny' | 'save' | 'applied' | 'clear';
      job_source_type:
        | 'remotive'
        | 'remoteok'
        | 'greenhouse'
        | 'lever'
        | 'ashby'
        | 'adzuna'
        | 'usajobs'
        | 'linkedin_email'
        | 'extension'
        | 'workday';
      remote_mode: 'remote' | 'hybrid' | 'onsite';
      score_source: 'llm' | 'heuristic' | 'learned';
      seniority_level:
        | 'intern'
        | 'junior'
        | 'mid'
        | 'senior'
        | 'staff'
        | 'principal'
        | 'director'
        | 'vp'
        | 'exec';
    };
    CompositeTypes: Record<never, never>;
  };
};

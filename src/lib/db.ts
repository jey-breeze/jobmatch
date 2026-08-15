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
          user_id: string;
          name: string;
          type: Database['public']['Enums']['job_source_type'];
          config: Json;
          active: boolean;
          last_run_at: string | null;
          last_run_status: string | null;
          last_run_message: string | null;
          last_run_job_count: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          type: Database['public']['Enums']['job_source_type'];
          config?: Json;
          active?: boolean;
          last_run_at?: string | null;
          last_run_status?: string | null;
          last_run_message?: string | null;
          last_run_job_count?: number | null;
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
          location: string | null;
          remote_mode: Database['public']['Enums']['remote_mode'] | null;
          salary_min: number | null;
          salary_max: number | null;
          salary_currency: string | null;
          description: string | null;
          url: string;
          posted_at: string | null;
          first_seen_at: string;
          raw: Json | null;
        };
        Insert: {
          id?: string;
          fingerprint: string;
          source_type: Database['public']['Enums']['job_source_type'];
          source_name?: string | null;
          external_id?: string | null;
          title: string;
          company: string;
          location?: string | null;
          remote_mode?: Database['public']['Enums']['remote_mode'] | null;
          salary_min?: number | null;
          salary_max?: number | null;
          salary_currency?: string | null;
          description?: string | null;
          url: string;
          posted_at?: string | null;
          first_seen_at?: string;
          raw?: Json | null;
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
      llm_usage: {
        Row: {
          user_id: string;
          day: string;
          calls: number;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          day?: string;
          calls?: number;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['llm_usage']['Insert']>;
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
        };
        Relationships: [];
      };
    };
    Functions: {
      claim_llm_calls: {
        Args: { p_user_id: string; p_count: number; p_cap: number };
        Returns: number;
      };
    };
    Enums: {
      company_size: 'seed' | 'early' | 'growth' | 'midmarket' | 'large' | 'enterprise';
      dealbreaker:
        | 'travel'
        | 'on_call'
        | 'onsite_required'
        | 'no_sponsorship'
        | 'contract_only'
        | 'security_clearance'
        | 'unpaid_equity_only';
      decision_action: 'approve' | 'deny' | 'save' | 'applied';
      job_source_type:
        | 'remotive'
        | 'remoteok'
        | 'greenhouse'
        | 'lever'
        | 'ashby'
        | 'adzuna'
        | 'usajobs'
        | 'linkedin_email';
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

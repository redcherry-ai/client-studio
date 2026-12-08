-- Enhancement E3b (spec v1.5 §10): enum values used by the concept selection
-- migration that follows (a new enum value cannot be used in the transaction that adds it).
alter type public.proof_type add value if not exists 'concept_selection';
alter type public.proof_status add value if not exists 'direction_selected';

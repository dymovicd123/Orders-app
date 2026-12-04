CREATE INDEX IF NOT EXISTS idx_critical_operations_target_status ON critical_operations(target_type,target_id,status,operation_type);

import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;

// null nếu chưa cấu hình → App hiện hướng dẫn thay vì bị crash
export const supabase = url && key ? createClient(url, key) : null;

export type Doc = { id: number; filename: string; status: string; page_count: number; error?: string };

export type Source = { document_id: number; filename: string; page: number; chunk_id: number; text: string; marker: string };

export type Msg = { role: string; content: string; citations?: Source[] };

// created_at / updated_at are null for conversations made before timestamps existed.
export type Conversation = { id: number; title: string; created_at?: string | null; updated_at?: string | null };

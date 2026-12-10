export interface NoteRecord {
  id: number;
  user_id: number;
  title: string;
  content: string;
  created_at?: string;
  updated_at?: string;
  [key: string]: unknown;
}

declare const Note: {
  getAllByUserId(userId: number): Promise<NoteRecord[]>;
  create(userId: number, title: string, content: string): Promise<number>;
  update(noteId: number | string, userId: number, title: string, content: string): Promise<number>;
  delete(noteId: number | string, userId: number): Promise<number>;
};

export = Note;

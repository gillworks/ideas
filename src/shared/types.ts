/** Rich text: a list of [text, decorations?] segments. Decorations are [kind, value?] tuples:
 *  b i s c _ (underline)  a:url  h:color  e:latex  p:pageId  u:userId  d:date  m:commentId */
export type Deco = [string, any?, ...any[]];
export type Seg = [string, Deco[]?];
export type RT = Seg[];

export interface Block {
  id: string; type: string;
  parent_id: string; parent_table: 'block' | 'collection' | 'space';
  content: string[]; props: Record<string, RT>; format: Record<string, any>;
  collection_id?: string; view_ids?: string[];
  alive: boolean; created: number; edited: number;
  created_by?: string; edited_by?: string; is_template?: boolean; deleted?: number;
}
export interface Option { id: string; value: string; color?: string; group?: string }
export interface Prop {
  name: string; type: string; options?: Option[]; number_format?: string; formula_text?: string;
  collection_id?: string; property?: string; relation_property?: string; target_property?: string; aggregation?: string;
  description?: string; [k: string]: any;
}
export interface Collection {
  id: string; name: RT; description?: RT; icon?: string; cover?: string;
  schema: Record<string, Prop>; format: Record<string, any>;
  parent_id: string; templates: string[]; alive: boolean;
}
export interface View {
  id: string; type: string; name: string; icon?: string; parent_id: string; collection_id: string;
  format: Record<string, any>; query: Record<string, any>; page_sort: string[]; alive: boolean;
}
export interface User { id: string; name: string; email?: string; photo?: string }
export interface Comment { id: string; block_id: string; text: RT; by?: string; created: number; resolved?: boolean }
export interface Workspace {
  id: 'workspace'; name: string; me: string; pages: string[]; favorites: string[]; recents: string[];
  settings: Record<string, any>;
}
export type Kind = 'block' | 'collection' | 'view' | 'user' | 'comment' | 'workspace';
export type RecordOf = { block: Block; collection: Collection; view: View; user: User; comment: Comment; workspace: Workspace };
export interface Op { kind: Kind; id: string; json: string | null }
export interface LinkMeta { title?: string; description?: string; icon?: string; image?: string }
export interface SavedFile { url: string; name: string; size: number }

export interface Api {
  load(): Promise<{ kind: Kind; json: string }[]>;
  commit(ops: Op[]): Promise<void>;
  saveFile(name: string, bytes: ArrayBuffer): Promise<SavedFile>;
  unfurl(url: string): Promise<LinkMeta>;
  openExternal(url: string): Promise<void>;
  revealFile(url: string): Promise<void>;
  snapshot(pageId: string, json: string): Promise<void>;
  listHistory(pageId: string): Promise<{ id: number; time: number }[]>;
  getHistory(id: number): Promise<string | null>;
  exportText(name: string, text: string): Promise<boolean>;
  backup(): Promise<string>;
  setTheme(mode: 'system' | 'light' | 'dark'): Promise<void>;
  dataPath(): Promise<string>;
  onMenu(cb: (cmd: string) => void): () => void;
}

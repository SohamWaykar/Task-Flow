export type Priority = "low" | "medium" | "high" | "urgent";
export type BoardRole = "owner" | "editor" | "viewer";

export interface Board {
  id: string;
  owner_id: string;
  title: string;
  description: string | null;
  color: string;
  created_at: string;
  updated_at: string;
}

export interface Column {
  id: string;
  board_id: string;
  title: string;
  position: number;
  created_at: string;
}

export interface Card {
  id: string;
  column_id: string;
  board_id: string;
  title: string;
  description: string | null;
  due_date: string | null;
  priority: Priority;
  position: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Profile {
  id: string;
  email: string;
  display_name: string | null;
  avatar_url: string | null;
}

export interface Comment {
  id: string;
  card_id: string;
  user_id: string;
  content: string;
  created_at: string;
}

export interface ActivityRow {
  id: string;
  board_id: string;
  actor_id: string | null;
  action: string;
  metadata: Record<string, any>;
  created_at: string;
}

export interface BoardMember {
  id: string;
  board_id: string;
  user_id: string;
  role: BoardRole;
  created_at: string;
}

export const PRIORITY_META: Record<Priority, { label: string; color: string; bg: string }> = {
  low: { label: "Low", color: "text-priority-low", bg: "bg-priority-low/15 text-priority-low" },
  medium: { label: "Medium", color: "text-priority-medium", bg: "bg-priority-medium/15 text-priority-medium" },
  high: { label: "High", color: "text-priority-high", bg: "bg-priority-high/15 text-priority-high" },
  urgent: { label: "Urgent", color: "text-priority-urgent", bg: "bg-priority-urgent/15 text-priority-urgent" },
};

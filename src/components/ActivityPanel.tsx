import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ActivityRow, Profile } from "@/lib/types";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Activity as ActivityIcon, ArrowRight, MessageSquare, Plus, Trash2, Edit3 } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  boardId: string;
  members: Profile[];
}

const ICONS: Record<string, any> = {
  "card.created": Plus,
  "card.moved": ArrowRight,
  "card.renamed": Edit3,
  "card.deleted": Trash2,
  "comment.added": MessageSquare,
  "column.created": Plus,
  "column.deleted": Trash2,
};

const describe = (a: ActivityRow, name: string) => {
  switch (a.action) {
    case "card.created": return <><b>{name}</b> created card <b>"{a.metadata.card_title}"</b></>;
    case "card.moved": return <><b>{name}</b> moved <b>"{a.metadata.card_title}"</b> from <b>{a.metadata.from}</b> to <b>{a.metadata.to}</b></>;
    case "card.renamed": return <><b>{name}</b> renamed a card to <b>"{a.metadata.title}"</b></>;
    case "card.deleted": return <><b>{name}</b> deleted card <b>"{a.metadata.card_title}"</b></>;
    case "comment.added": return <><b>{name}</b> commented on <b>"{a.metadata.card_title}"</b></>;
    case "column.created": return <><b>{name}</b> created column <b>"{a.metadata.title}"</b></>;
    case "column.deleted": return <><b>{name}</b> deleted a column</>;
    default: return <><b>{name}</b> {a.action}</>;
  }
};

export const ActivityPanel = ({ open, onOpenChange, boardId, members }: Props) => {
  const [items, setItems] = useState<ActivityRow[]>([]);
  const memberMap = new Map(members.map((m) => [m.id, m]));

  useEffect(() => {
    if (!open) return;
    supabase.from("activity").select("*").eq("board_id", boardId).order("created_at", { ascending: false }).limit(100)
      .then(({ data }) => setItems((data ?? []) as ActivityRow[]));
    const ch = supabase.channel(`activity:${boardId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "activity", filter: `board_id=eq.${boardId}` }, (payload) => {
        setItems((p) => [payload.new as ActivityRow, ...p]);
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [open, boardId]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2"><ActivityIcon className="h-4 w-4" />Activity</SheetTitle>
        </SheetHeader>
        <div className="mt-4 space-y-3 overflow-y-auto scrollbar-thin h-[calc(100vh-6rem)] pr-2">
          {items.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-8">No activity yet.</p>
          )}
          {items.map((a) => {
            const author = a.actor_id ? memberMap.get(a.actor_id) : null;
            const name = author?.display_name ?? author?.email ?? "Someone";
            const Icon = ICONS[a.action] ?? ActivityIcon;
            return (
              <div key={a.id} className="flex gap-3 rounded-lg border border-border bg-card/50 p-3 animate-fade-in">
                <Avatar className="h-7 w-7 shrink-0">
                  <AvatarImage src={author?.avatar_url ?? undefined} />
                  <AvatarFallback className="text-[10px] gradient-primary text-primary-foreground">{name.slice(0,2).toUpperCase()}</AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <div className="text-sm leading-snug">
                    <Icon className="inline h-3.5 w-3.5 mr-1 text-muted-foreground -mt-0.5" />
                    {describe(a, name)}
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">{formatDistanceToNow(new Date(a.created_at), { addSuffix: true })}</div>
                </div>
              </div>
            );
          })}
        </div>
      </SheetContent>
    </Sheet>
  );
};

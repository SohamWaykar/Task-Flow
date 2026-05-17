import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card as CardT, Comment, Profile, Priority, PRIORITY_META } from "@/lib/types";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Calendar as CalIcon, Loader2, Send, Trash2, Users, Flag, X } from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";
import { toast } from "sonner";

interface Props {
  cardId: string;
  onClose: () => void;
  members: Profile[];
  assignees: string[];
  onActivity: (action: string, metadata: Record<string, any>) => Promise<void>;
}

export const CardDetail = ({ cardId, onClose, members, assignees, onActivity }: Props) => {
  const { user } = useAuth();
  const [card, setCard] = useState<CardT | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(true);
  const [titleDraft, setTitleDraft] = useState("");
  const [descDraft, setDescDraft] = useState("");
  const [newComment, setNewComment] = useState("");
  const [posting, setPosting] = useState(false);

  useEffect(() => {
    setLoading(true);
    (async () => {
      const [{ data: c }, { data: cs }] = await Promise.all([
        supabase.from("cards").select("*").eq("id", cardId).maybeSingle(),
        supabase.from("comments").select("*").eq("card_id", cardId).order("created_at"),
      ]);
      setCard(c as CardT | null);
      setTitleDraft((c as any)?.title ?? "");
      setDescDraft((c as any)?.description ?? "");
      setComments((cs ?? []) as Comment[]);
      setLoading(false);
    })();

    const ch = supabase.channel(`card:${cardId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "comments", filter: `card_id=eq.${cardId}` }, (payload) => {
        if (payload.eventType === "INSERT") setComments((p) => [...p.filter((x) => x.id !== (payload.new as any).id), payload.new as Comment]);
        if (payload.eventType === "DELETE") setComments((p) => p.filter((c) => c.id !== (payload.old as any).id));
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "cards", filter: `id=eq.${cardId}` }, (payload) => {
        const next = payload.new as CardT;
        setCard(next);
        // Only sync drafts if they match the previous server value (don't clobber typing)
        setTitleDraft((d) => d === card?.title ? next.title : d);
        setDescDraft((d) => d === (card?.description ?? "") ? (next.description ?? "") : d);
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [cardId]);

  const updateField = async (patch: Partial<CardT>) => {
    setCard((p) => (p ? { ...p, ...patch } : p));
    await supabase.from("cards").update(patch).eq("id", cardId);
  };

  const saveTitle = async () => {
    if (!card || !titleDraft.trim() || titleDraft === card.title) return;
    await updateField({ title: titleDraft.trim() });
    onActivity("card.renamed", { card_id: cardId, title: titleDraft.trim() });
  };

  const saveDesc = async () => {
    if (!card || descDraft === (card.description ?? "")) return;
    await updateField({ description: descDraft });
  };

  const addComment = async () => {
    if (!user || !newComment.trim()) return;
    setPosting(true);
    const { error } = await supabase.from("comments").insert({ card_id: cardId, user_id: user.id, content: newComment.trim() });
    if (error) toast.error(error.message);
    else {
      onActivity("comment.added", { card_id: cardId, card_title: card?.title });
      setNewComment("");
    }
    setPosting(false);
  };

  const toggleAssignee = async (userId: string) => {
    if (assignees.includes(userId)) {
      await supabase.from("card_assignees").delete().eq("card_id", cardId).eq("user_id", userId);
    } else {
      await supabase.from("card_assignees").insert({ card_id: cardId, user_id: userId });
    }
  };

  const deleteCard = async () => {
    if (!confirm("Delete this card?")) return;
    await supabase.from("cards").delete().eq("id", cardId);
    onActivity("card.deleted", { card_title: card?.title });
    onClose();
  };

  const memberMap = new Map(members.map((m) => [m.id, m]));

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-xl p-0 flex flex-col">
        {loading || !card ? (
          <div className="flex flex-1 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
        ) : (
          <>
            <SheetHeader className="border-b border-border p-4 sr-only">
              <SheetTitle>Card details</SheetTitle>
            </SheetHeader>

            <div className="flex-1 overflow-y-auto scrollbar-thin">
              <div className="p-6 space-y-6">
                <Input
                  value={titleDraft} onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={saveTitle}
                  className="text-xl font-semibold border-0 px-0 focus-visible:ring-0 h-auto py-0"
                  maxLength={200}
                />

                {/* Meta row */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground uppercase mb-1.5 flex items-center gap-1.5"><Flag className="h-3 w-3" />Priority</label>
                    <Select value={card.priority} onValueChange={(v) => updateField({ priority: v as Priority })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(Object.keys(PRIORITY_META) as Priority[]).map((p) => (
                          <SelectItem key={p} value={p}>{PRIORITY_META[p].label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground uppercase mb-1.5 flex items-center gap-1.5"><CalIcon className="h-3 w-3" />Due date</label>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className="w-full justify-start font-normal">
                          {card.due_date ? format(new Date(card.due_date), "PPP") : <span className="text-muted-foreground">No due date</span>}
                          {card.due_date && (
                            <X className="ml-auto h-3.5 w-3.5 hover:text-destructive" onClick={(e) => { e.stopPropagation(); updateField({ due_date: null }); }} />
                          )}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar mode="single" selected={card.due_date ? new Date(card.due_date) : undefined} onSelect={(d) => updateField({ due_date: d ? d.toISOString() : null })} initialFocus />
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>

                {/* Assignees */}
                <div>
                  <label className="text-xs font-semibold text-muted-foreground uppercase mb-1.5 flex items-center gap-1.5"><Users className="h-3 w-3" />Assignees</label>
                  <div className="flex flex-wrap gap-2">
                    {members.map((m) => {
                      const active = assignees.includes(m.id);
                      return (
                        <button key={m.id} onClick={() => toggleAssignee(m.id)}
                          className={`flex items-center gap-1.5 rounded-full border pl-0.5 pr-2.5 py-0.5 text-xs transition-all ${
                            active ? "bg-primary/10 border-primary text-primary font-medium" : "border-border text-muted-foreground hover:border-primary/40 opacity-60 hover:opacity-100"
                          }`}>
                          <Avatar className="h-5 w-5">
                            <AvatarImage src={m.avatar_url ?? undefined} />
                            <AvatarFallback className="text-[9px] gradient-primary text-primary-foreground">{(m.display_name ?? m.email).slice(0,2).toUpperCase()}</AvatarFallback>
                          </Avatar>
                          {m.display_name ?? m.email}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Description */}
                <div>
                  <label className="text-xs font-semibold text-muted-foreground uppercase mb-1.5 block">Description</label>
                  <Textarea
                    value={descDraft} onChange={(e) => setDescDraft(e.target.value)} onBlur={saveDesc}
                    placeholder="Add a more detailed description..." rows={4} maxLength={5000}
                  />
                </div>

                {/* Comments */}
                <div>
                  <label className="text-xs font-semibold text-muted-foreground uppercase mb-3 block">Comments ({comments.length})</label>
                  <div className="space-y-3">
                    {comments.map((c) => {
                      const author = memberMap.get(c.user_id);
                      return (
                        <div key={c.id} className="flex gap-2.5">
                          <Avatar className="h-7 w-7 shrink-0">
                            <AvatarImage src={author?.avatar_url ?? undefined} />
                            <AvatarFallback className="text-[10px] gradient-primary text-primary-foreground">{(author?.display_name ?? author?.email ?? "?").slice(0,2).toUpperCase()}</AvatarFallback>
                          </Avatar>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-baseline gap-2">
                              <span className="text-sm font-medium">{author?.display_name ?? author?.email ?? "Someone"}</span>
                              <span className="text-[11px] text-muted-foreground">{formatDistanceToNow(new Date(c.created_at), { addSuffix: true })}</span>
                            </div>
                            <div className="mt-0.5 text-sm text-foreground/90 whitespace-pre-wrap break-words">{c.content}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-3 flex gap-2">
                    <Textarea
                      value={newComment} onChange={(e) => setNewComment(e.target.value)}
                      placeholder="Write a comment..." rows={2} maxLength={2000}
                      onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) addComment(); }}
                    />
                    <Button onClick={addComment} disabled={posting || !newComment.trim()} className="gradient-primary text-primary-foreground self-end">
                      {posting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    </Button>
                  </div>
                </div>
              </div>
            </div>

            <div className="border-t border-border p-3 flex justify-between items-center">
              <Button variant="ghost" size="sm" onClick={deleteCard} className="text-destructive hover:text-destructive">
                <Trash2 className="h-3.5 w-3.5 mr-1.5" />Delete card
              </Button>
              <Button variant="outline" size="sm" onClick={onClose}>Close</Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
};

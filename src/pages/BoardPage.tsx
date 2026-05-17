import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { DragDropContext, Droppable, Draggable, DropResult } from "@hello-pangea/dnd";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Board, Card as CardT, Column as ColumnT, Profile, Priority, PRIORITY_META } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Search, Share2, Activity as ActivityIcon, Loader2, MoreHorizontal, Trash2 } from "lucide-react";
import { colorClass } from "@/components/Sidebar";
import { CardDetail } from "@/components/CardDetail";
import { ShareDialog } from "@/components/ShareDialog";
import { ActivityPanel } from "@/components/ActivityPanel";
import { toast } from "sonner";
import { formatDistanceToNow, isPast } from "date-fns";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

const POS_GAP = 1024;

const BoardPage = () => {
  const { boardId } = useParams<{ boardId: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [board, setBoard] = useState<Board | null>(null);
  const [columns, setColumns] = useState<ColumnT[]>([]);
  const [cards, setCards] = useState<CardT[]>([]);
  const [members, setMembers] = useState<Profile[]>([]);
  const [assignees, setAssignees] = useState<Record<string, string[]>>({}); // card_id -> user_ids
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<"all" | Priority>("all");
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [presence, setPresence] = useState<Record<string, { name: string; avatar?: string }>>({});
  const [editingCardBy, setEditingCardBy] = useState<Record<string, string>>({}); // card_id -> user name

  const presenceChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  // ---- Initial load ----
  useEffect(() => {
    if (!boardId || !user) return;
    setLoading(true);
    (async () => {
      const [{ data: b, error: bErr }, { data: cols }, { data: cs }, { data: bms }, { data: cas }] = await Promise.all([
        supabase.from("boards").select("*").eq("id", boardId).maybeSingle(),
        supabase.from("columns").select("*").eq("board_id", boardId).order("position"),
        supabase.from("cards").select("*").eq("board_id", boardId).order("position"),
        supabase.from("board_members").select("user_id").eq("board_id", boardId),
        supabase.from("card_assignees").select("card_id, user_id"),
      ]);
      if (bErr || !b) { toast.error("Board not found"); navigate("/"); return; }
      setBoard(b as Board); setColumns(cols ?? []); setCards(cs ?? []);

      const userIds = Array.from(new Set((bms ?? []).map((m: any) => m.user_id)));
      if (userIds.length) {
        const { data: profs } = await supabase.from("profiles").select("*").in("id", userIds);
        setMembers((profs ?? []) as Profile[]);
      }
      const aMap: Record<string, string[]> = {};
      cas?.forEach((a: any) => { (aMap[a.card_id] ||= []).push(a.user_id); });
      setAssignees(aMap);
      setLoading(false);
    })();
  }, [boardId, user, navigate]);

  // ---- Realtime subscriptions ----
  useEffect(() => {
    if (!boardId || !user) return;
    const ch = supabase
      .channel(`board:${boardId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "cards", filter: `board_id=eq.${boardId}` }, (payload) => {
        if (payload.eventType === "INSERT") setCards((p) => upsertSorted(p, payload.new as CardT));
        if (payload.eventType === "UPDATE") setCards((p) => upsertSorted(p, payload.new as CardT));
        if (payload.eventType === "DELETE") setCards((p) => p.filter((c) => c.id !== (payload.old as any).id));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "columns", filter: `board_id=eq.${boardId}` }, (payload) => {
        if (payload.eventType === "INSERT") setColumns((p) => [...p, payload.new as ColumnT].sort((a, b) => a.position - b.position));
        if (payload.eventType === "UPDATE") setColumns((p) => p.map((c) => c.id === (payload.new as any).id ? payload.new as ColumnT : c).sort((a, b) => a.position - b.position));
        if (payload.eventType === "DELETE") setColumns((p) => p.filter((c) => c.id !== (payload.old as any).id));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "card_assignees" }, (payload) => {
        if (payload.eventType === "INSERT") {
          const r = payload.new as any;
          setAssignees((p) => ({ ...p, [r.card_id]: Array.from(new Set([...(p[r.card_id] || []), r.user_id])) }));
        }
        if (payload.eventType === "DELETE") {
          const r = payload.old as any;
          setAssignees((p) => ({ ...p, [r.card_id]: (p[r.card_id] || []).filter((u) => u !== r.user_id) }));
        }
      })
      .subscribe();

    // Presence
    const pCh = supabase.channel(`presence:${boardId}`, { config: { presence: { key: user.id } } });
    pCh.on("presence", { event: "sync" }, () => {
      const state = pCh.presenceState() as Record<string, Array<{ name: string; avatar?: string; editing_card_id?: string }>>;
      const flat: Record<string, { name: string; avatar?: string }> = {};
      const editMap: Record<string, string> = {};
      Object.entries(state).forEach(([uid, metas]) => {
        if (uid === user.id) return;
        const m = metas[0];
        if (m) {
          flat[uid] = { name: m.name, avatar: m.avatar };
          if (m.editing_card_id) editMap[m.editing_card_id] = m.name;
        }
      });
      setPresence(flat);
      setEditingCardBy(editMap);
    });
    pCh.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        const me = members.find((m) => m.id === user.id);
        await pCh.track({
          name: me?.display_name ?? user.email ?? "Someone",
          avatar: me?.avatar_url ?? null,
          editing_card_id: openCardId,
        });
      }
    });
    presenceChannelRef.current = pCh;

    return () => { supabase.removeChannel(ch); supabase.removeChannel(pCh); };
  }, [boardId, user, members.length]);

  // Update presence when openCardId changes
  useEffect(() => {
    const pCh = presenceChannelRef.current;
    if (!pCh || !user) return;
    const me = members.find((m) => m.id === user.id);
    pCh.track({
      name: me?.display_name ?? user.email ?? "Someone",
      avatar: me?.avatar_url ?? null,
      editing_card_id: openCardId,
    });
  }, [openCardId, members, user]);

  // ---- Derived ----
  const cardsByCol = useMemo(() => {
    const map: Record<string, CardT[]> = {};
    columns.forEach((c) => (map[c.id] = []));
    cards.forEach((c) => { (map[c.column_id] ||= []).push(c); });
    Object.values(map).forEach((arr) => arr.sort((a, b) => a.position - b.position));
    return map;
  }, [cards, columns]);

  const filterCard = (c: CardT) => {
    if (priorityFilter !== "all" && c.priority !== priorityFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      if (!c.title.toLowerCase().includes(q) && !(c.description?.toLowerCase().includes(q))) return false;
    }
    return true;
  };

  // ---- Mutations ----
  const logActivity = async (action: string, metadata: Record<string, any>) => {
    if (!user || !boardId) return;
    await supabase.from("activity").insert({ board_id: boardId, actor_id: user.id, action, metadata });
  };

  const handleDragEnd = async (result: DropResult) => {
    const { destination, source, draggableId, type } = result;
    if (!destination) return;
    if (destination.droppableId === source.droppableId && destination.index === source.index) return;

    if (type === "column") {
      const reordered = Array.from(columns);
      const [moved] = reordered.splice(source.index, 1);
      reordered.splice(destination.index, 0, moved);
      const before = reordered[destination.index - 1]?.position;
      const after = reordered[destination.index + 1]?.position;
      const newPos = computeNewPos(before, after);
      reordered[destination.index] = { ...moved, position: newPos };
      setColumns(reordered);
      await supabase.from("columns").update({ position: newPos }).eq("id", moved.id);
      return;
    }

    // Card move
    const card = cards.find((c) => c.id === draggableId);
    if (!card) return;
    const destColId = destination.droppableId;
    const srcColId = source.droppableId;

    const destCards = cards.filter((c) => c.column_id === destColId && c.id !== draggableId).sort((a, b) => a.position - b.position);
    const before = destCards[destination.index - 1]?.position;
    const after = destCards[destination.index]?.position;
    const newPos = computeNewPos(before, after);

    // optimistic
    setCards((prev) => prev.map((c) => c.id === draggableId ? { ...c, column_id: destColId, position: newPos } : c));

    const { error } = await supabase.from("cards").update({ column_id: destColId, position: newPos }).eq("id", draggableId);
    if (error) { toast.error("Move failed"); return; }

    if (srcColId !== destColId) {
      const fromCol = columns.find((c) => c.id === srcColId)?.title;
      const toCol = columns.find((c) => c.id === destColId)?.title;
      logActivity("card.moved", { card_id: card.id, card_title: card.title, from: fromCol, to: toCol });
    }
  };

  const addColumn = async () => {
    if (!boardId) return;
    const lastPos = columns[columns.length - 1]?.position ?? 0;
    const { data, error } = await supabase.from("columns").insert({ board_id: boardId, title: "New column", position: lastPos + POS_GAP }).select().single();
    if (error) return toast.error(error.message);
    if (data) {
      setColumns((p) => [...p, data as ColumnT]);
      logActivity("column.created", { title: data.title });
    }
  };

  const renameColumn = async (id: string, title: string) => {
    setColumns((p) => p.map((c) => c.id === id ? { ...c, title } : c));
    await supabase.from("columns").update({ title }).eq("id", id);
  };

  const deleteColumn = async (id: string) => {
    setColumns((p) => p.filter((c) => c.id !== id));
    setCards((p) => p.filter((c) => c.column_id !== id));
    await supabase.from("columns").delete().eq("id", id);
    logActivity("column.deleted", {});
  };

  const addCard = async (columnId: string, title: string) => {
    if (!boardId || !user || !title.trim()) return;
    const colCards = cards.filter((c) => c.column_id === columnId);
    const lastPos = colCards[colCards.length - 1]?.position ?? 0;
    const { data, error } = await supabase.from("cards").insert({
      board_id: boardId, column_id: columnId, title: title.trim(),
      position: lastPos + POS_GAP, priority: "medium", created_by: user.id,
    }).select().single();
    if (error) return toast.error(error.message);
    if (data) {
      setCards((p) => upsertSorted(p, data as CardT));
      logActivity("card.created", { card_id: data.id, card_title: data.title });
    }
  };

  if (loading || !board) {
    return <div className="flex h-full items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  }

  const presenceUsers = Object.values(presence);

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background/95 backdrop-blur px-6">
        <div className={`h-7 w-7 rounded-lg bg-gradient-to-br ${colorClass(board.color)}`} />
        <h1 className="font-semibold truncate">{board.title}</h1>
        <div className="ml-4 flex items-center -space-x-2">
          <TooltipProvider>
            {presenceUsers.slice(0, 5).map((p, i) => (
              <Tooltip key={i}>
                <TooltipTrigger asChild>
                  <Avatar className="h-7 w-7 ring-2 ring-background">
                    <AvatarImage src={p.avatar} />
                    <AvatarFallback className="bg-success/20 text-success text-[10px] font-semibold">{p.name.slice(0,2).toUpperCase()}</AvatarFallback>
                  </Avatar>
                </TooltipTrigger>
                <TooltipContent>{p.name} is here</TooltipContent>
              </Tooltip>
            ))}
          </TooltipProvider>
          {presenceUsers.length > 0 && <span className="ml-3 text-xs text-success font-medium">● live</span>}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search cards..." className="h-8 w-48 pl-8 text-sm" />
          </div>
          <Select value={priorityFilter} onValueChange={(v) => setPriorityFilter(v as any)}>
            <SelectTrigger className="h-8 w-32 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All priorities</SelectItem>
              {(Object.keys(PRIORITY_META) as Priority[]).map((p) => (
                <SelectItem key={p} value={p}>{PRIORITY_META[p].label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="ghost" size="sm" onClick={() => setActivityOpen(true)}>
            <ActivityIcon className="h-4 w-4 mr-1.5" />Activity
          </Button>
          <Button size="sm" onClick={() => setShareOpen(true)} className="gradient-primary text-primary-foreground">
            <Share2 className="h-4 w-4 mr-1.5" />Share
          </Button>
        </div>
      </header>

      {/* Board canvas */}
      <div className="flex-1 overflow-x-auto overflow-y-hidden scrollbar-thin gradient-mesh">
        <DragDropContext onDragEnd={handleDragEnd}>
          <Droppable droppableId="board" direction="horizontal" type="column">
            {(provided) => (
              <div ref={provided.innerRef} {...provided.droppableProps} className="flex h-full items-start gap-4 p-6">
                {columns.map((col, idx) => (
                  <Draggable key={col.id} draggableId={col.id} index={idx}>
                    {(prov) => (
                      <div ref={prov.innerRef} {...prov.draggableProps} className="w-72 shrink-0">
                        <ColumnView
                          column={col} dragHandleProps={prov.dragHandleProps}
                          cards={(cardsByCol[col.id] || []).filter(filterCard)}
                          allCards={cardsByCol[col.id] || []}
                          assignees={assignees} members={members}
                          editingCardBy={editingCardBy}
                          onCardClick={setOpenCardId}
                          onAddCard={(t) => addCard(col.id, t)}
                          onRename={(t) => renameColumn(col.id, t)}
                          onDelete={() => deleteColumn(col.id)}
                        />
                      </div>
                    )}
                  </Draggable>
                ))}
                {provided.placeholder}
                <button onClick={addColumn} className="w-72 shrink-0 h-12 rounded-xl border-2 border-dashed border-border hover:border-primary hover:bg-primary/5 text-muted-foreground hover:text-primary transition-colors flex items-center justify-center gap-2 text-sm font-medium">
                  <Plus className="h-4 w-4" /> Add column
                </button>
              </div>
            )}
          </Droppable>
        </DragDropContext>
      </div>

      {openCardId && (
        <CardDetail
          cardId={openCardId} onClose={() => setOpenCardId(null)}
          members={members} assignees={assignees[openCardId] || []}
          onActivity={logActivity}
        />
      )}
      <ShareDialog open={shareOpen} onOpenChange={setShareOpen} board={board} members={members} />
      <ActivityPanel open={activityOpen} onOpenChange={setActivityOpen} boardId={board.id} members={members} />
    </div>
  );
};

const upsertSorted = (arr: CardT[], item: CardT) => {
  const idx = arr.findIndex((c) => c.id === item.id);
  if (idx >= 0) { const copy = [...arr]; copy[idx] = item; return copy; }
  return [...arr, item];
};

const computeNewPos = (before?: number, after?: number) => {
  if (before == null && after == null) return POS_GAP;
  if (before == null) return after! - POS_GAP;
  if (after == null) return before + POS_GAP;
  return (before + after) / 2;
};

// ============ Column ============
const ColumnView = ({
  column, cards, allCards, dragHandleProps, assignees, members, editingCardBy,
  onCardClick, onAddCard, onRename, onDelete,
}: {
  column: ColumnT; cards: CardT[]; allCards: CardT[]; dragHandleProps: any;
  assignees: Record<string, string[]>; members: Profile[]; editingCardBy: Record<string, string>;
  onCardClick: (id: string) => void; onAddCard: (title: string) => void;
  onRename: (title: string) => void; onDelete: () => void;
}) => {
  const [adding, setAdding] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [editing, setEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(column.title);

  return (
    <div className="flex max-h-full flex-col rounded-xl bg-card/60 backdrop-blur border border-border shadow-card">
      <div {...dragHandleProps} className="flex items-center justify-between gap-2 px-3 py-2.5 cursor-grab active:cursor-grabbing">
        {editing ? (
          <Input
            value={titleDraft} onChange={(e) => setTitleDraft(e.target.value)} autoFocus
            onBlur={() => { setEditing(false); if (titleDraft.trim()) onRename(titleDraft.trim()); }}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
            className="h-7 text-sm font-semibold"
          />
        ) : (
          <button onClick={() => setEditing(true)} className="text-sm font-semibold flex-1 text-left truncate">{column.title}</button>
        )}
        <span className="text-xs text-muted-foreground tabular-nums">{allCards.length}</span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="rounded p-0.5 hover:bg-muted text-muted-foreground"><MoreHorizontal className="h-4 w-4" /></button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setEditing(true)}>Rename</DropdownMenuItem>
            <DropdownMenuItem onClick={onDelete} className="text-destructive">
              <Trash2 className="h-3.5 w-3.5 mr-2" />Delete column
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Droppable droppableId={column.id} type="card">
        {(provided, snapshot) => (
          <div
            ref={provided.innerRef} {...provided.droppableProps}
            className={`flex-1 min-h-[40px] overflow-y-auto scrollbar-thin px-2 pb-2 space-y-2 transition-colors ${snapshot.isDraggingOver ? "bg-primary/5" : ""}`}
          >
            {cards.map((card, idx) => (
              <Draggable key={card.id} draggableId={card.id} index={idx}>
                {(prov, snap) => (
                  <div
                    ref={prov.innerRef} {...prov.draggableProps} {...prov.dragHandleProps}
                    style={prov.draggableProps.style}
                    className={`group rounded-lg border border-border bg-card p-3 shadow-sm hover:shadow-md hover:border-primary/30 cursor-pointer transition-all ${snap.isDragging ? "shadow-elegant ring-2 ring-primary/40 rotate-1" : ""}`}
                    onClick={() => onCardClick(card.id)}
                  >
                    <CardView card={card} assigneeIds={assignees[card.id] || []} members={members} editingBy={editingCardBy[card.id]} />
                  </div>
                )}
              </Draggable>
            ))}
            {provided.placeholder}
          </div>
        )}
      </Droppable>

      <div className="p-2 border-t border-border">
        {adding ? (
          <div className="space-y-2">
            <Input
              value={newTitle} onChange={(e) => setNewTitle(e.target.value)} autoFocus
              placeholder="Card title" maxLength={200}
              onKeyDown={(e) => {
                if (e.key === "Enter") { onAddCard(newTitle); setNewTitle(""); setAdding(false); }
                if (e.key === "Escape") { setNewTitle(""); setAdding(false); }
              }}
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={() => { onAddCard(newTitle); setNewTitle(""); setAdding(false); }} className="gradient-primary text-primary-foreground">Add</Button>
              <Button size="sm" variant="ghost" onClick={() => { setAdding(false); setNewTitle(""); }}>Cancel</Button>
            </div>
          </div>
        ) : (
          <button onClick={() => setAdding(true)} className="w-full rounded-md py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground transition-colors flex items-center justify-center gap-1.5">
            <Plus className="h-3.5 w-3.5" /> Add a card
          </button>
        )}
      </div>
    </div>
  );
};

// ============ Card ============
const CardView = ({ card, assigneeIds, members, editingBy }: {
  card: CardT; assigneeIds: string[]; members: Profile[]; editingBy?: string;
}) => {
  const meta = PRIORITY_META[card.priority];
  const due = card.due_date ? new Date(card.due_date) : null;
  const overdue = due && isPast(due);
  const cardAssignees = members.filter((m) => assigneeIds.includes(m.id));

  return (
    <>
      {editingBy && (
        <div className="mb-1.5 inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-medium text-success">
          <span className="h-1.5 w-1.5 rounded-full bg-success animate-pulse" />
          {editingBy} editing
        </div>
      )}
      <h4 className="text-sm font-medium leading-snug line-clamp-3">{card.title}</h4>
      {card.description && <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{card.description}</p>}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium ${meta.bg}`}>{meta.label}</span>
          {due && (
            <span className={`text-[11px] tabular-nums ${overdue ? "text-destructive font-medium" : "text-muted-foreground"}`}>
              {formatDistanceToNow(due, { addSuffix: true })}
            </span>
          )}
        </div>
        {cardAssignees.length > 0 && (
          <div className="flex -space-x-1.5">
            {cardAssignees.slice(0, 3).map((a) => (
              <Avatar key={a.id} className="h-5 w-5 ring-2 ring-card">
                <AvatarImage src={a.avatar_url ?? undefined} />
                <AvatarFallback className="text-[9px] gradient-primary text-primary-foreground">
                  {(a.display_name ?? a.email).slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
            ))}
          </div>
        )}
      </div>
    </>
  );
};

export default BoardPage;

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { colorClass } from "@/components/Sidebar";
import { Board } from "@/lib/types";
import { CheckSquare, Clock, Plus, Sparkles, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDistanceToNow } from "date-fns";

const Home = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [boards, setBoards] = useState<Board[]>([]);
  const [memberCounts, setMemberCounts] = useState<Record<string, number>>({});
  const [cardCounts, setCardCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data: bs } = await supabase.from("boards").select("*").order("updated_at", { ascending: false });
      setBoards(bs ?? []);
      if (bs && bs.length) {
        const ids = bs.map((b) => b.id);
        const [{ data: members }, { data: cards }] = await Promise.all([
          supabase.from("board_members").select("board_id").in("board_id", ids),
          supabase.from("cards").select("board_id").in("board_id", ids),
        ]);
        const mc: Record<string, number> = {};
        members?.forEach((m: any) => { mc[m.board_id] = (mc[m.board_id] ?? 0) + 1; });
        const cc: Record<string, number> = {};
        cards?.forEach((c: any) => { cc[c.board_id] = (cc[c.board_id] ?? 0) + 1; });
        setMemberCounts(mc); setCardCounts(cc);
      }
      setLoading(false);
    })();
  }, [user]);

  return (
    <div className="h-full overflow-y-auto scrollbar-thin gradient-mesh">
      <div className="mx-auto max-w-7xl px-8 py-10">
        <header className="mb-10 animate-fade-in">
          <div className="flex items-center gap-2 text-sm text-muted-foreground mb-2">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Welcome back</span>
          </div>
          <h1 className="text-4xl font-bold tracking-tight text-balance">Your boards</h1>
          <p className="mt-2 text-muted-foreground">Pick a board to jump back in, or create a new one from the sidebar.</p>
        </header>

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-40 rounded-2xl bg-card/50 border border-border animate-pulse" />
            ))}
          </div>
        ) : boards.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/50 p-16 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl gradient-primary shadow-glow">
              <CheckSquare className="h-6 w-6 text-primary-foreground" />
            </div>
            <h2 className="text-lg font-semibold">No boards yet</h2>
            <p className="mt-1 text-sm text-muted-foreground">Create your first board to start organizing work.</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 animate-fade-in">
            {boards.map((b) => (
              <button
                key={b.id} onClick={() => navigate(`/board/${b.id}`)}
                className="group relative overflow-hidden rounded-2xl border border-border bg-card p-5 text-left shadow-card hover:shadow-elegant hover:-translate-y-0.5 transition-all"
              >
                <div className={`absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r ${colorClass(b.color)}`} />
                <div className={`mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ${colorClass(b.color)} shadow-md`}>
                  <CheckSquare className="h-5 w-5 text-white" />
                </div>
                <h3 className="font-semibold text-lg truncate group-hover:text-primary transition-colors">{b.title}</h3>
                {b.description && <p className="mt-1 text-sm text-muted-foreground line-clamp-2">{b.description}</p>}
                <div className="mt-4 flex items-center gap-4 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1"><CheckSquare className="h-3 w-3" />{cardCounts[b.id] ?? 0} cards</span>
                  <span className="flex items-center gap-1"><Users className="h-3 w-3" />{memberCounts[b.id] ?? 1}</span>
                  <span className="flex items-center gap-1"><Clock className="h-3 w-3" />{formatDistanceToNow(new Date(b.updated_at), { addSuffix: true })}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default Home;

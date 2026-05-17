import { useEffect, useState } from "react";
import { NavLink, useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator, DropdownMenuLabel } from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { CheckSquare, Plus, LayoutGrid, Moon, Sun, LogOut, Sparkles, Loader2 } from "lucide-react";
import { toast } from "sonner";

interface BoardLite { id: string; title: string; color: string }

const COLORS = [
  { name: "indigo", value: "from-indigo-500 to-violet-500" },
  { name: "rose", value: "from-rose-500 to-pink-500" },
  { name: "emerald", value: "from-emerald-500 to-teal-500" },
  { name: "amber", value: "from-amber-500 to-orange-500" },
  { name: "sky", value: "from-sky-500 to-blue-500" },
  { name: "fuchsia", value: "from-fuchsia-500 to-purple-500" },
];

export const colorClass = (name: string) =>
  COLORS.find((c) => c.name === name)?.value ?? COLORS[0].value;

export const Sidebar = () => {
  const { user, signOut } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const { boardId } = useParams();
  const [boards, setBoards] = useState<BoardLite[]>([]);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [color, setColor] = useState("indigo");
  const [busy, setBusy] = useState(false);
  const [profileName, setProfileName] = useState<string>("");

  useEffect(() => {
    if (!user) return;
    supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle()
      .then(({ data }) => setProfileName(data?.display_name ?? user.email ?? ""));
    loadBoards();
    const ch = supabase.channel("sidebar-boards")
      .on("postgres_changes", { event: "*", schema: "public", table: "boards" }, () => loadBoards())
      .on("postgres_changes", { event: "*", schema: "public", table: "board_members", filter: `user_id=eq.${user.id}` }, () => loadBoards())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [user]);

  const loadBoards = async () => {
    const { data } = await supabase.from("boards").select("id, title, color").order("created_at", { ascending: false });
    setBoards(data ?? []);
  };

  const createBoard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !user) return;
    setBusy(true);
    const { data, error } = await supabase.from("boards").insert({ title: title.trim(), color, owner_id: user.id }).select().single();
    if (error) { toast.error(error.message); setBusy(false); return; }
    // Default columns
    const cols = ["Todo", "In Progress", "Done"].map((t, i) => ({ board_id: data.id, title: t, position: i }));
    await supabase.from("columns").insert(cols);
    toast.success("Board created");
    setTitle(""); setColor("indigo"); setOpen(false); setBusy(false);
    navigate(`/board/${data.id}`);
  };

  const initials = (profileName || user?.email || "?").slice(0, 2).toUpperCase();

  return (
    <aside className="flex h-screen w-64 shrink-0 flex-col gradient-sidebar border-r border-sidebar-border">
      <div className="flex h-14 items-center gap-2 px-4 border-b border-sidebar-border">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg gradient-primary shadow-glow">
          <CheckSquare className="h-4 w-4 text-primary-foreground" />
        </div>
        <span className="font-bold tracking-tight">TaskFlow</span>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin px-3 py-4">
        <div className="mb-2 flex items-center justify-between px-2">
          <span className="text-xs font-semibold uppercase text-sidebar-foreground/60 tracking-wider">Boards</span>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-sidebar-foreground/70 hover:text-sidebar-foreground">
                <Plus className="h-4 w-4" />
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>New board</DialogTitle>
              </DialogHeader>
              <form onSubmit={createBoard} className="space-y-4">
                <div>
                  <label className="text-sm font-medium">Title</label>
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Q4 Roadmap" autoFocus maxLength={80} />
                </div>
                <div>
                  <label className="text-sm font-medium block mb-2">Color</label>
                  <div className="flex gap-2">
                    {COLORS.map((c) => (
                      <button
                        type="button" key={c.name} onClick={() => setColor(c.name)}
                        className={`h-8 w-8 rounded-lg bg-gradient-to-br ${c.value} ring-offset-2 ring-offset-background transition-all ${color === c.name ? "ring-2 ring-primary scale-110" : ""}`}
                        aria-label={c.name}
                      />
                    ))}
                  </div>
                </div>
                <DialogFooter>
                  <Button type="submit" disabled={busy || !title.trim()} className="gradient-primary text-primary-foreground">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create board"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        {boards.length === 0 && (
          <div className="px-2 py-8 text-center text-xs text-sidebar-foreground/50">
            <Sparkles className="mx-auto mb-2 h-5 w-5 opacity-50" />
            No boards yet.<br />Create your first one.
          </div>
        )}

        <nav className="space-y-0.5">
          {boards.map((b) => (
            <NavLink
              key={b.id} to={`/board/${b.id}`}
              className={({ isActive }) =>
                `group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors ${
                  isActive || boardId === b.id
                    ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                    : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
                }`
              }
            >
              <div className={`h-5 w-5 shrink-0 rounded-md bg-gradient-to-br ${colorClass(b.color)}`} />
              <span className="truncate">{b.title}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="border-t border-sidebar-border p-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-sidebar-accent transition-colors">
              <Avatar className="h-8 w-8">
                <AvatarImage src={user?.user_metadata?.avatar_url} />
                <AvatarFallback className="gradient-primary text-primary-foreground text-xs font-semibold">{initials}</AvatarFallback>
              </Avatar>
              <div className="flex-1 text-left min-w-0">
                <div className="text-sm font-medium truncate">{profileName || user?.email}</div>
                <div className="text-xs text-sidebar-foreground/60 truncate">{user?.email}</div>
              </div>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>My account</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={toggle}>
              {theme === "dark" ? <Sun className="h-4 w-4 mr-2" /> : <Moon className="h-4 w-4 mr-2" />}
              {theme === "dark" ? "Light mode" : "Dark mode"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={signOut} className="text-destructive">
              <LogOut className="h-4 w-4 mr-2" />Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  );
};

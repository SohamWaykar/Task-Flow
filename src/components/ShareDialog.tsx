import { useEffect, useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Board, Profile } from "@/lib/types";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { toast } from "sonner";
import { Copy, Loader2, Mail, Link as LinkIcon, Trash2 } from "lucide-react";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  board: Board;
  members: Profile[];
}

const emailSchema = z.string().trim().email().max(255);

export const ShareDialog = ({ open, onOpenChange, board, members }: Props) => {
  const { user } = useAuth();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [invites, setInvites] = useState<{ id: string; token: string }[]>([]);

  useEffect(() => {
    if (!open) return;
    supabase.from("board_invites").select("id, token").eq("board_id", board.id).then(({ data }) => setInvites(data ?? []));
  }, [open, board.id]);

  const inviteByEmail = async () => {
    try {
      const validEmail = emailSchema.parse(email);
      setBusy(true);
      const { data, error } = await supabase.rpc("invite_member_by_email", { _board_id: board.id, _email: validEmail });
      if (error) throw error;
      if (data === false) toast.error("No TaskFlow user with that email — share the invite link instead.");
      else toast.success(`${validEmail} added to board`);
      setEmail("");
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to invite");
    } finally { setBusy(false); }
  };

  const createInvite = async () => {
    if (!user) return;
    setBusy(true);
    const { data, error } = await supabase.from("board_invites").insert({ board_id: board.id, created_by: user.id, role: "editor" }).select().single();
    if (error) toast.error(error.message);
    else { setInvites((p) => [...p, { id: data.id, token: data.token }]); toast.success("Invite link created"); }
    setBusy(false);
  };

  const removeInvite = async (id: string) => {
    setInvites((p) => p.filter((i) => i.id !== id));
    await supabase.from("board_invites").delete().eq("id", id);
  };

  const removeMember = async (userId: string) => {
    if (userId === board.owner_id) return;
    if (!confirm("Remove this member?")) return;
    await supabase.from("board_members").delete().eq("board_id", board.id).eq("user_id", userId);
    toast.success("Member removed");
  };

  const inviteUrl = (token: string) => `${window.location.origin}/invite/${token}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Share "{board.title}"</DialogTitle></DialogHeader>
        <Tabs defaultValue="email">
          <TabsList className="grid grid-cols-2 w-full">
            <TabsTrigger value="email"><Mail className="h-3.5 w-3.5 mr-1.5" />Email</TabsTrigger>
            <TabsTrigger value="link"><LinkIcon className="h-3.5 w-3.5 mr-1.5" />Invite link</TabsTrigger>
          </TabsList>
          <TabsContent value="email" className="space-y-3 pt-2">
            <p className="text-xs text-muted-foreground">Add anyone with a TaskFlow account by their email.</p>
            <div className="flex gap-2">
              <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teammate@company.com" type="email" />
              <Button onClick={inviteByEmail} disabled={busy || !email} className="gradient-primary text-primary-foreground">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add"}
              </Button>
            </div>
          </TabsContent>
          <TabsContent value="link" className="space-y-3 pt-2">
            <p className="text-xs text-muted-foreground">Anyone with this link who signs in can join the board.</p>
            <Button onClick={createInvite} disabled={busy} variant="outline" className="w-full">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <><LinkIcon className="h-3.5 w-3.5 mr-2" />Generate new link</>}
            </Button>
            <div className="space-y-2 max-h-40 overflow-y-auto scrollbar-thin">
              {invites.map((inv) => (
                <div key={inv.id} className="flex items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2 py-1.5">
                  <code className="flex-1 truncate text-xs font-mono">{inviteUrl(inv.token)}</code>
                  <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => { navigator.clipboard.writeText(inviteUrl(inv.token)); toast.success("Copied!"); }}>
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => removeInvite(inv.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </TabsContent>
        </Tabs>

        <div className="border-t border-border pt-4">
          <h4 className="text-xs font-semibold text-muted-foreground uppercase mb-2">Members ({members.length})</h4>
          <div className="space-y-1.5 max-h-48 overflow-y-auto scrollbar-thin">
            {members.map((m) => (
              <div key={m.id} className="flex items-center gap-2.5 rounded-md p-1.5 hover:bg-muted/50">
                <Avatar className="h-7 w-7">
                  <AvatarImage src={m.avatar_url ?? undefined} />
                  <AvatarFallback className="text-[10px] gradient-primary text-primary-foreground">{(m.display_name ?? m.email).slice(0,2).toUpperCase()}</AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{m.display_name ?? m.email}</div>
                  <div className="text-xs text-muted-foreground truncate">{m.email}</div>
                </div>
                {m.id === board.owner_id ? (
                  <span className="text-[10px] font-semibold uppercase text-primary bg-primary/10 px-1.5 py-0.5 rounded">Owner</span>
                ) : user?.id === board.owner_id && (
                  <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => removeMember(m.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

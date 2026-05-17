import { useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

const InviteAccept = () => {
  const { token } = useParams<{ token: string }>();
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      sessionStorage.setItem("pending_invite", token ?? "");
      navigate(`/auth?invite=${token}`);
      return;
    }
    (async () => {
      const { data, error } = await supabase.rpc("accept_board_invite", { _token: token! });
      sessionStorage.removeItem("pending_invite");
      if (error) {
        toast.error(error.message);
        navigate("/");
      } else {
        toast.success("Joined board!");
        navigate(`/board/${data}`);
      }
    })();
  }, [token, user, loading, navigate]);

  return (
    <div className="flex h-screen items-center justify-center bg-background gradient-mesh">
      <div className="text-center">
        <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
        <p className="mt-4 text-sm text-muted-foreground">Joining board...</p>
      </div>
    </div>
  );
};

export default InviteAccept;

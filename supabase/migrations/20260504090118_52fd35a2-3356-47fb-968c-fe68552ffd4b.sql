
-- ============ ENUMS ============
CREATE TYPE public.board_role AS ENUM ('owner', 'editor', 'viewer');
CREATE TYPE public.card_priority AS ENUM ('low', 'medium', 'high', 'urgent');

-- ============ PROFILES ============
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  display_name TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- ============ BOARDS ============
CREATE TABLE public.boards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  color TEXT NOT NULL DEFAULT 'indigo',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.boards ENABLE ROW LEVEL SECURITY;

-- ============ BOARD MEMBERS ============
CREATE TABLE public.board_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id UUID NOT NULL REFERENCES public.boards(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.board_role NOT NULL DEFAULT 'editor',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(board_id, user_id)
);
ALTER TABLE public.board_members ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_board_members_user ON public.board_members(user_id);
CREATE INDEX idx_board_members_board ON public.board_members(board_id);

-- ============ SECURITY DEFINER HELPERS ============
CREATE OR REPLACE FUNCTION public.is_board_member(_board_id UUID, _user_id UUID)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.board_members
    WHERE board_id = _board_id AND user_id = _user_id
  );
$$;

CREATE OR REPLACE FUNCTION public.board_role_of(_board_id UUID, _user_id UUID)
RETURNS public.board_role LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.board_members
  WHERE board_id = _board_id AND user_id = _user_id LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.can_edit_board(_board_id UUID, _user_id UUID)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.board_members
    WHERE board_id = _board_id AND user_id = _user_id AND role IN ('owner','editor')
  );
$$;

CREATE OR REPLACE FUNCTION public.shares_board_with(_other_user UUID, _self UUID)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.board_members bm1
    JOIN public.board_members bm2 ON bm1.board_id = bm2.board_id
    WHERE bm1.user_id = _self AND bm2.user_id = _other_user
  );
$$;

-- ============ PROFILES RLS ============
CREATE POLICY "View own profile" ON public.profiles FOR SELECT
  USING (auth.uid() = id);
CREATE POLICY "View profiles of board collaborators" ON public.profiles FOR SELECT
  USING (public.shares_board_with(id, auth.uid()));
CREATE POLICY "Update own profile" ON public.profiles FOR UPDATE
  USING (auth.uid() = id);
CREATE POLICY "Insert own profile" ON public.profiles FOR INSERT
  WITH CHECK (auth.uid() = id);

-- ============ BOARDS RLS ============
CREATE POLICY "Members view boards" ON public.boards FOR SELECT
  USING (public.is_board_member(id, auth.uid()));
CREATE POLICY "Authenticated create boards" ON public.boards FOR INSERT
  WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "Editors update boards" ON public.boards FOR UPDATE
  USING (public.can_edit_board(id, auth.uid()));
CREATE POLICY "Owner deletes board" ON public.boards FOR DELETE
  USING (auth.uid() = owner_id);

-- ============ BOARD MEMBERS RLS ============
CREATE POLICY "Members view board members" ON public.board_members FOR SELECT
  USING (public.is_board_member(board_id, auth.uid()));
CREATE POLICY "Owner adds members" ON public.board_members FOR INSERT
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.boards WHERE id = board_id AND owner_id = auth.uid())
    OR user_id = auth.uid() -- self-add via invite handled in function
  );
CREATE POLICY "Owner removes members" ON public.board_members FOR DELETE
  USING (
    EXISTS (SELECT 1 FROM public.boards WHERE id = board_id AND owner_id = auth.uid())
    OR user_id = auth.uid()
  );
CREATE POLICY "Owner updates member roles" ON public.board_members FOR UPDATE
  USING (EXISTS (SELECT 1 FROM public.boards WHERE id = board_id AND owner_id = auth.uid()));

-- ============ BOARD INVITES ============
CREATE TABLE public.board_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id UUID NOT NULL REFERENCES public.boards(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(18), 'base64'),
  role public.board_role NOT NULL DEFAULT 'editor',
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.board_invites ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_invites_token ON public.board_invites(token);

CREATE POLICY "Members view invites" ON public.board_invites FOR SELECT
  USING (public.is_board_member(board_id, auth.uid()));
CREATE POLICY "Editors create invites" ON public.board_invites FOR INSERT
  WITH CHECK (public.can_edit_board(board_id, auth.uid()) AND created_by = auth.uid());
CREATE POLICY "Editors delete invites" ON public.board_invites FOR DELETE
  USING (public.can_edit_board(board_id, auth.uid()));

-- ============ COLUMNS ============
CREATE TABLE public.columns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id UUID NOT NULL REFERENCES public.boards(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  position DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.columns ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_columns_board ON public.columns(board_id, position);

CREATE POLICY "Members view columns" ON public.columns FOR SELECT
  USING (public.is_board_member(board_id, auth.uid()));
CREATE POLICY "Editors insert columns" ON public.columns FOR INSERT
  WITH CHECK (public.can_edit_board(board_id, auth.uid()));
CREATE POLICY "Editors update columns" ON public.columns FOR UPDATE
  USING (public.can_edit_board(board_id, auth.uid()));
CREATE POLICY "Editors delete columns" ON public.columns FOR DELETE
  USING (public.can_edit_board(board_id, auth.uid()));

-- ============ CARDS ============
CREATE TABLE public.cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  column_id UUID NOT NULL REFERENCES public.columns(id) ON DELETE CASCADE,
  board_id UUID NOT NULL REFERENCES public.boards(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  due_date TIMESTAMPTZ,
  priority public.card_priority NOT NULL DEFAULT 'medium',
  position DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.cards ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_cards_column ON public.cards(column_id, position);
CREATE INDEX idx_cards_board ON public.cards(board_id);
CREATE INDEX idx_cards_due ON public.cards(due_date) WHERE due_date IS NOT NULL;

CREATE POLICY "Members view cards" ON public.cards FOR SELECT
  USING (public.is_board_member(board_id, auth.uid()));
CREATE POLICY "Editors insert cards" ON public.cards FOR INSERT
  WITH CHECK (public.can_edit_board(board_id, auth.uid()));
CREATE POLICY "Editors update cards" ON public.cards FOR UPDATE
  USING (public.can_edit_board(board_id, auth.uid()));
CREATE POLICY "Editors delete cards" ON public.cards FOR DELETE
  USING (public.can_edit_board(board_id, auth.uid()));

-- ============ CARD ASSIGNEES ============
CREATE TABLE public.card_assignees (
  card_id UUID NOT NULL REFERENCES public.cards(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (card_id, user_id)
);
ALTER TABLE public.card_assignees ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.card_board(_card_id UUID)
RETURNS UUID LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT board_id FROM public.cards WHERE id = _card_id;
$$;

CREATE POLICY "Members view assignees" ON public.card_assignees FOR SELECT
  USING (public.is_board_member(public.card_board(card_id), auth.uid()));
CREATE POLICY "Editors add assignees" ON public.card_assignees FOR INSERT
  WITH CHECK (public.can_edit_board(public.card_board(card_id), auth.uid()));
CREATE POLICY "Editors remove assignees" ON public.card_assignees FOR DELETE
  USING (public.can_edit_board(public.card_board(card_id), auth.uid()));

-- ============ COMMENTS ============
CREATE TABLE public.comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id UUID NOT NULL REFERENCES public.cards(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_comments_card ON public.comments(card_id, created_at);

CREATE POLICY "Members view comments" ON public.comments FOR SELECT
  USING (public.is_board_member(public.card_board(card_id), auth.uid()));
CREATE POLICY "Editors create comments" ON public.comments FOR INSERT
  WITH CHECK (public.can_edit_board(public.card_board(card_id), auth.uid()) AND user_id = auth.uid());
CREATE POLICY "Authors delete own comments" ON public.comments FOR DELETE
  USING (user_id = auth.uid());
CREATE POLICY "Authors update own comments" ON public.comments FOR UPDATE
  USING (user_id = auth.uid());

-- ============ ACTIVITY ============
CREATE TABLE public.activity (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id UUID NOT NULL REFERENCES public.boards(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.activity ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_activity_board ON public.activity(board_id, created_at DESC);

CREATE POLICY "Members view activity" ON public.activity FOR SELECT
  USING (public.is_board_member(board_id, auth.uid()));
CREATE POLICY "Members write activity" ON public.activity FOR INSERT
  WITH CHECK (public.is_board_member(board_id, auth.uid()) AND actor_id = auth.uid());

-- ============ NOTIFICATIONS LOG ============
CREATE TABLE public.notifications_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id UUID NOT NULL REFERENCES public.cards(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (card_id, user_id, kind)
);
ALTER TABLE public.notifications_log ENABLE ROW LEVEL SECURITY;
-- No client policies — service role only.

-- ============ TRIGGERS ============
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name, avatar_url)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'display_name', NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    NEW.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Auto-add owner as board member
CREATE OR REPLACE FUNCTION public.handle_new_board()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.board_members (board_id, user_id, role)
  VALUES (NEW.id, NEW.owner_id, 'owner')
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
CREATE TRIGGER on_board_created
  AFTER INSERT ON public.boards
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_board();

-- updated_at triggers
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;
CREATE TRIGGER boards_touch BEFORE UPDATE ON public.boards
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER cards_touch BEFORE UPDATE ON public.cards
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER profiles_touch BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ============ INVITE ACCEPT FUNCTION ============
CREATE OR REPLACE FUNCTION public.accept_board_invite(_token TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_invite public.board_invites;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO v_invite FROM public.board_invites WHERE token = _token;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid invite';
  END IF;
  IF v_invite.expires_at IS NOT NULL AND v_invite.expires_at < now() THEN
    RAISE EXCEPTION 'Invite expired';
  END IF;

  INSERT INTO public.board_members (board_id, user_id, role)
  VALUES (v_invite.board_id, auth.uid(), v_invite.role)
  ON CONFLICT (board_id, user_id) DO NOTHING;

  RETURN v_invite.board_id;
END;
$$;

-- ============ INVITE BY EMAIL ============
CREATE OR REPLACE FUNCTION public.invite_member_by_email(_board_id UUID, _email TEXT, _role public.board_role DEFAULT 'editor')
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user_id UUID;
BEGIN
  IF NOT public.can_edit_board(_board_id, auth.uid()) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  SELECT id INTO v_user_id FROM public.profiles WHERE lower(email) = lower(_email);
  IF v_user_id IS NULL THEN
    RETURN FALSE;
  END IF;
  INSERT INTO public.board_members (board_id, user_id, role)
  VALUES (_board_id, v_user_id, _role)
  ON CONFLICT (board_id, user_id) DO NOTHING;
  RETURN TRUE;
END;
$$;

-- ============ REALTIME ============
ALTER TABLE public.boards REPLICA IDENTITY FULL;
ALTER TABLE public.columns REPLICA IDENTITY FULL;
ALTER TABLE public.cards REPLICA IDENTITY FULL;
ALTER TABLE public.comments REPLICA IDENTITY FULL;
ALTER TABLE public.activity REPLICA IDENTITY FULL;
ALTER TABLE public.card_assignees REPLICA IDENTITY FULL;
ALTER TABLE public.board_members REPLICA IDENTITY FULL;

ALTER PUBLICATION supabase_realtime ADD TABLE public.boards;
ALTER PUBLICATION supabase_realtime ADD TABLE public.columns;
ALTER PUBLICATION supabase_realtime ADD TABLE public.cards;
ALTER PUBLICATION supabase_realtime ADD TABLE public.comments;
ALTER PUBLICATION supabase_realtime ADD TABLE public.activity;
ALTER PUBLICATION supabase_realtime ADD TABLE public.card_assignees;
ALTER PUBLICATION supabase_realtime ADD TABLE public.board_members;

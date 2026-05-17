
-- Restrict execute to authenticated users only
REVOKE EXECUTE ON FUNCTION public.is_board_member(UUID, UUID) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.board_role_of(UUID, UUID) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.can_edit_board(UUID, UUID) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.shares_board_with(UUID, UUID) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.card_board(UUID) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.accept_board_invite(TEXT) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.invite_member_by_email(UUID, TEXT, public.board_role) FROM anon, public;

GRANT EXECUTE ON FUNCTION public.is_board_member(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.board_role_of(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_board(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.shares_board_with(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.card_board(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_board_invite(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.invite_member_by_email(UUID, TEXT, public.board_role) TO authenticated;

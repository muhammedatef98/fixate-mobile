/**
 * A link can carry sign-in tokens, and anyone can send a link. Opening one
 * must never swap the account on this phone: orders, chats and ID photos would
 * then land in the sender's account. So tokens are used only to refresh the
 * account already signed in, or to finish a sign-in started on this phone.
 */
export interface LinkSessionInput {
  /** Account signed in on this phone, if any. */
  currentUserId: string | null;
  /** Account the link's token belongs to, as confirmed by the server. */
  linkUserId: string | null;
  /** The user tapped "continue with Google" moments ago. */
  isSignInPending: boolean;
}

export const shouldUseLinkSession = ({
  currentUserId,
  linkUserId,
  isSignInPending,
}: LinkSessionInput): boolean => {
  if (!linkUserId) return false;
  return currentUserId ? currentUserId === linkUserId : isSignInPending;
};

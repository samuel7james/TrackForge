import { Suspense } from "react";
import { EditorView } from "@/modules/editor/editor-view";
import { getCurrentUser } from "@/lib/auth/session";

export default async function NewTrackEditorPage() {
  // No sign-in required to build -- only Save asks for an account.
  const user = await getCurrentUser();
  return (
    <Suspense fallback={null}>
      <EditorView slug={null} username={user?.username ?? null} />
    </Suspense>
  );
}

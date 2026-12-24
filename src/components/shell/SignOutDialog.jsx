"use client";

import { Loader2, LogOut } from "lucide-react";
import { useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/AuthContext";

// Confirms a sign-out from the workspace. "All devices" ends every sign-in of this account,
// e.g. after using a shared or lost computer.
export default function SignOutDialog({ open, onOpenChange }) {
  const { logout } = useAuth();
  const [everywhere, setEverywhere] = useState(false);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    // logout() navigates away; the dialog stays busy until the page changes.
    await logout({ everywhere });
  };

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        if (!next) setEverywhere(false);
        onOpenChange(next);
      }}
    >
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>Sign out of HospitalOS?</AlertDialogTitle>
          <AlertDialogDescription>
            Your session ends on this computer and in its other open tabs. Unsaved triage drafts kept on this
            computer are cleared.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="flex items-start gap-3 rounded-lg border p-3">
          <Checkbox
            id="signout-everywhere"
            checked={everywhere}
            onCheckedChange={(value) => setEverywhere(value === true)}
            disabled={busy}
            className="mt-0.5"
          />
          <Label htmlFor="signout-everywhere" className="grid gap-1 font-normal leading-snug">
            <span className="font-medium">Sign out of all my devices</span>
            <span className="text-xs text-muted-foreground">
              Use this if you signed in on a shared or lost device. You&apos;ll need to sign in again everywhere.
            </span>
          </Label>
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button onClick={confirm} disabled={busy} autoFocus>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
            {busy ? "Signing out…" : "Sign out"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

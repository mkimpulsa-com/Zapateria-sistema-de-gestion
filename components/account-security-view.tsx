"use client";

import { FormEvent, useState } from "react";
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  updatePassword,
} from "firebase/auth";
import { auth } from "@/lib/firebase";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  KeyRound,
  Lock,
  Mail,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Send,
} from "lucide-react";

interface AccountSecurityViewProps {
  setToast?: (msg: string) => void;
}

export function AccountSecurityView({ setToast }: AccountSecurityViewProps) {
  const currentUser = auth?.currentUser;
  const userEmail = currentUser?.email || "";
  const hasPasswordProvider = Boolean(
    currentUser?.providerData?.some((p) => p.providerId === "password")
  );

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);

  const [busyChange, setBusyChange] = useState(false);
  const [busyEmail, setBusyEmail] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [resetEmailSent, setResetEmailSent] = useState(false);

  const handleDirectPasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    if (!auth?.currentUser || !userEmail) {
      setErrorMsg("No se detectó una sesión activa con correo electrónico.");
      return;
    }
    if (!currentPassword) {
      setErrorMsg("Ingresá tu contraseña actual para confirmar tu identidad.");
      return;
    }
    if (newPassword.length < 6) {
      setErrorMsg("La nueva contraseña debe tener al menos 6 caracteres.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg("La nueva contraseña y su confirmación no coinciden.");
      return;
    }
    if (newPassword === currentPassword) {
      setErrorMsg("La nueva contraseña debe ser diferente a la actual.");
      return;
    }

    setBusyChange(true);
    try {
      const credential = EmailAuthProvider.credential(userEmail, currentPassword);
      await reauthenticateWithCredential(auth.currentUser, credential);
      await updatePassword(auth.currentUser, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      const msg = "Contraseña actualizada correctamente.";
      setSuccessMsg(msg);
      setToast?.(msg);
    } catch (err: any) {
      const code = String(err?.code || "");
      if (code.includes("wrong-password") || code.includes("invalid-credential")) {
        setErrorMsg("La contraseña actual ingresada es incorrecta.");
      } else if (code.includes("weak-password")) {
        setErrorMsg("La nueva contraseña es demasiado débil. Usá al menos 6 caracteres.");
      } else if (code.includes("too-many-requests")) {
        setErrorMsg("Demasiados intentos fallidos. Esperá unos minutos o usá el envío por correo.");
      } else if (code.includes("requires-recent-login")) {
        setErrorMsg("Por seguridad, cerrá sesión y volvé a ingresar antes de cambiar la contraseña.");
      } else {
        setErrorMsg(err?.message || "No se pudo actualizar la contraseña.");
      }
    } finally {
      setBusyChange(false);
    }
  };

  const handleSendResetEmail = async () => {
    setErrorMsg("");
    setSuccessMsg("");
    setResetEmailSent(false);

    if (!auth || !userEmail) {
      setErrorMsg("No se encontró un correo electrónico asociado a esta cuenta.");
      return;
    }

    setBusyEmail(true);
    try {
      await sendPasswordResetEmail(auth, userEmail);
      setResetEmailSent(true);
      setToast?.(`Enlace de cambio de clave enviado a ${userEmail}`);
    } catch (err: any) {
      const code = String(err?.code || "");
      if (code.includes("too-many-requests")) {
        setErrorMsg("Ya se enviaron demasiados correos recientemente. Esperá unos minutos.");
      } else {
        setErrorMsg(err?.message || "No se pudo enviar el correo de cambio de clave.");
      }
    } finally {
      setBusyEmail(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="settings-panel border-0 shadow-sm">
        <CardHeader className="border-b">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="settings-panel-icon">
                <KeyRound className="size-5" />
              </span>
              <div>
                <CardTitle>Seguridad y Cambio de Clave</CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">
                  Cambiá la contraseña de acceso de tu correo electrónico de forma directa o mediante enlace seguro al mail.
                </p>
              </div>
            </div>
            {userEmail && (
              <Badge variant="outline" className="gap-1.5 py-1 px-2.5 font-mono text-xs">
                <Mail className="size-3.5 text-primary" />
                {userEmail}
              </Badge>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-6 pt-5">
          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-900 p-3.5 text-xs text-red-700 dark:text-red-300 font-semibold">
              <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-900 p-3.5 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
              <CheckCircle2 className="size-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Opción 1: Cambio directo de contraseña */}
            <div className="rounded-2xl border bg-card p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <span className="grid size-9 place-items-center rounded-xl bg-primary/10 text-primary">
                  <Lock className="size-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-foreground">
                    Cambiar contraseña ahora
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Ingresá tu clave actual y elegí la nueva contraseña.
                  </p>
                </div>
              </div>

              {!hasPasswordProvider ? (
                <div className="rounded-xl border border-amber-300/60 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-300 space-y-2">
                  <p className="font-bold">Tu cuenta inició sesión con Google</p>
                  <p>
                    Para crear o cambiar una contraseña de acceso con correo y clave para <strong>{userEmail}</strong>, usá el botón <strong>"Enviar enlace a mi correo"</strong> de al lado.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleDirectPasswordChange} className="space-y-3.5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground block">
                      Contraseña actual *
                    </label>
                    <div className="relative">
                      <Input
                        type={showCurrent ? "text" : "password"}
                        required
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="Ingresá tu clave actual"
                        className="h-10 rounded-xl pr-10"
                        autoComplete="current-password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCurrent(!showCurrent)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                        tabIndex={-1}
                      >
                        {showCurrent ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground block">
                      Nueva contraseña * (mínimo 6 caracteres)
                    </label>
                    <div className="relative">
                      <Input
                        type={showNew ? "text" : "password"}
                        required
                        minLength={6}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Escribí la nueva contraseña"
                        className="h-10 rounded-xl pr-10"
                        autoComplete="new-password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNew(!showNew)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                        tabIndex={-1}
                      >
                        {showNew ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground block">
                      Confirmar nueva contraseña *
                    </label>
                    <Input
                      type={showNew ? "text" : "password"}
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repetí la nueva contraseña"
                      className="h-10 rounded-xl"
                      autoComplete="new-password"
                    />
                  </div>

                  <Button
                    type="submit"
                    disabled={busyChange || !currentPassword || !newPassword || !confirmPassword}
                    className="w-full h-10 rounded-xl font-bold gap-2"
                  >
                    <ShieldCheck className="size-4" />
                    {busyChange ? "Actualizando contraseña…" : "Guardar nueva contraseña"}
                  </Button>
                </form>
              )}
            </div>

            {/* Opción 2: Enviar enlace de restablecimiento al correo */}
            <div className="rounded-2xl border bg-muted/20 p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <span className="grid size-9 place-items-center rounded-xl bg-emerald-500/15 text-emerald-600">
                    <Mail className="size-4" />
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">
                      Cambiar clave por correo electrónico
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Recibí un enlace seguro en tu casilla sin necesidad de recordar la clave actual.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border bg-background/80 p-3.5 text-xs space-y-1">
                  <span className="text-muted-foreground block">Correo de acceso configurado:</span>
                  <span className="font-mono font-bold text-sm text-foreground break-all">
                    {userEmail || "Sin correo detectado"}
                  </span>
                </div>

                {resetEmailSent && (
                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300 space-y-1">
                    <p className="font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="size-4" />
                      ¡Correo enviado con éxito!
                    </p>
                    <p>
                      Revisá tu bandeja de entrada (o la carpeta de Spam) en <strong>{userEmail}</strong> y hacé clic en el enlace para definir tu nueva clave.
                    </p>
                  </div>
                )}
              </div>

              <Button
                type="button"
                variant="outline"
                disabled={busyEmail || !userEmail}
                onClick={handleSendResetEmail}
                className="w-full h-10 rounded-xl font-bold gap-2 border-emerald-500/40 hover:bg-emerald-500/10 hover:text-emerald-700 dark:hover:text-emerald-300"
              >
                <Send className="size-4" />
                {busyEmail ? "Enviando enlace…" : "Enviar enlace de cambio de clave a mi correo"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

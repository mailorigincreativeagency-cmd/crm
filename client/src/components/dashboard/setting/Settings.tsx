// components/dashboard/setting/Settings.tsx
import React, { useState, useEffect, useRef } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { UserAvatar } from "@/components/ui/user-avatar";
import { AvatarCropDialog } from "./AvatarCropDialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  PageHeader,
  SurfaceCard,
  responsiveDialogClass,
} from "../shared";
import {
  User,
  Mail,
  Phone,
  Building2,
  Shield,
  Key,
  Camera,
  LogOut,
  Loader2,
  CheckCircle2,
  FileText,
  Clock,
  Check,
  ArrowRight,
  Receipt,
  Sun,
  Moon,
  Monitor,
  Palette,
  Trash2,
  Upload,
  Bell,
  ChevronDown,
} from "lucide-react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { useNavigate, useLocation } from "react-router-dom";
import { NotificationPreferences } from "../notifications/NotificationPreferences";
import { ConnectedAiApps } from "./ConnectedAiApps";
import apiClient from "@/api/client";
import { useAuthStore, useNotificationStore } from "@/stores";
import LeaveRequest from "../leave_management/LeaveRequest";

export default function Settings() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout, updateUser } = useAuthStore();
  const unreadCount = useNotificationStore((state) => state.unreadCount);
  const { theme, setTheme } = useTheme();
  const [notificationsOpen, setNotificationsOpen] = useState(() => {
    const params = new URLSearchParams(location.search);
    return params.get("tab") === "notifications";
  });

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("tab") === "notifications") {
      setNotificationsOpen(true);
      const el = document.getElementById("notifications");
      if (el) {
        setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
      }
    }
  }, [location.search]);

  // ==================== STATE ====================
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [isSavingPhone, setIsSavingPhone] = useState(false);
  const [phone, setPhone] = useState(user?.phone || "");
  const [phoneError, setPhoneError] = useState("");
  const [switchingWorkspace, setSwitchingWorkspace] = useState<string | null>(
    null,
  );

  // Workspace data
  const workspaces = user?.workspaces || [];
  const currentWorkspaceId = user?.activeWorkspaceId;

  // Password form
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string>>(
    {},
  );
  const [isPasswordDialogOpen, setIsPasswordDialogOpen] = useState(false);

  // ==================== SYNC PHONE FROM USER ====================
  useEffect(() => {
    if (user?.phone) {
      setPhone(user.phone);
    }
  }, [user?.phone]);

  // ==================== WORKSPACE SWITCH ====================

  const handleSwitchWorkspace = async (
    workspaceId: string,
    workspaceName: string,
  ) => {
    if (workspaceId === currentWorkspaceId) {
      toast.info("You are already in this workspace");
      return;
    }

    setSwitchingWorkspace(workspaceId);
    try {
      const response = await apiClient.post(
        `/workspaces/${workspaceId}/switch`,
      );

      if (response.data.success) {
        const { id, name, accessToken, permissions, role } = response.data.data;

        // ✅ Update store with new token (which has correct workspaceId)
        if (user) {
          useAuthStore.getState().setAuth(
            {
              ...user,
              activeWorkspaceId: id,
              activeWorkspaceName: name,
              role: role,
              permissions: permissions,
            },
            accessToken,
          );
        }

        toast.success(`Switched to "${name}"`, {
          description: "Redirecting to dashboard...",
        });

        setTimeout(() => navigate("/dashboard"), 500);
      }
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Failed to switch workspace");
    } finally {
      setSwitchingWorkspace(null);
    }
  };

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [isCropOpen, setIsCropOpen] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isRemovingAvatar, setIsRemovingAvatar] = useState(false);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);

  const ALLOWED_AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];

  const handleAvatarFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!ALLOWED_AVATAR_TYPES.includes(file.type)) {
      toast.error("Please select a JPG, PNG, or WebP image (SVG is not allowed).");
      return;
    }

    setCropFile(file);
    setIsCropOpen(true);
  };

  const handleConfirmAvatarCrop = async (blob: Blob, filename: string) => {
    setIsUploadingAvatar(true);
    try {
      const formData = new FormData();
      formData.append("avatar", blob, filename);

      const response = await apiClient.post("/users/me/avatar", formData);
      if (response.data?.success) {
        updateUser({ avatar: response.data.data.avatar });
        toast.success("Profile picture updated!");
        setIsCropOpen(false);
        setCropFile(null);
      } else {
        toast.error(response.data?.error || "Failed to upload profile picture.");
      }
    } catch (err: any) {
      toast.error(
        err.response?.data?.error ||
          err.response?.data?.message ||
          "Failed to upload profile picture.",
      );
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setIsRemovingAvatar(true);
    try {
      const response = await apiClient.delete("/users/me/avatar");
      if (response.data?.success) {
        updateUser({ avatar: null });
        toast.success("Profile picture removed.");
        setConfirmRemoveOpen(false);
      } else {
        toast.error(response.data?.error || "Failed to remove profile picture.");
      }
    } catch (err: any) {
      toast.error(
        err.response?.data?.error ||
          err.response?.data?.message ||
          "Failed to remove profile picture.",
      );
    } finally {
      setIsRemovingAvatar(false);
    }
  };

  // ==================== PHONE UPDATE ====================
  const handleUpdatePhone = async () => {
    if (!phone.trim()) {
      setPhoneError("Phone number is required");
      return;
    }

    const phoneRegex = /^\+?[\d\s-]{10,15}$/;
    if (!phoneRegex.test(phone.replace(/\s/g, ""))) {
      setPhoneError("Please enter a valid phone number");
      return;
    }

    setIsSavingPhone(true);
    setPhoneError("");
    try {
      const response = await apiClient.put(`/users/${user?.id}`, {
        phone: phone.trim(),
      });

      if (response.data.success && user) {
        useAuthStore.getState().setAuth(
          {
            ...user,
            phone: phone.trim(),
          },
          useAuthStore.getState().accessToken ?? "",
        );

        toast.success("Phone number updated!");
      }
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Failed to update phone");
    } finally {
      setIsSavingPhone(false);
    }
  };

  // ==================== PASSWORD CHANGE ====================
  const validatePasswordForm = (): boolean => {
    const errors: Record<string, string> = {};

    if (!passwordForm.currentPassword) {
      errors.currentPassword = "Current password is required";
    }

    if (!passwordForm.newPassword) {
      errors.newPassword = "New password is required";
    } else if (passwordForm.newPassword.length < 8) {
      errors.newPassword = "Must be at least 8 characters";
    } else if (!/[A-Z]/.test(passwordForm.newPassword)) {
      errors.newPassword = "Must contain an uppercase letter";
    } else if (!/[a-z]/.test(passwordForm.newPassword)) {
      errors.newPassword = "Must contain a lowercase letter";
    } else if (!/[0-9]/.test(passwordForm.newPassword)) {
      errors.newPassword = "Must contain a number";
    }

    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      errors.confirmPassword = "Passwords do not match";
    }

    setPasswordErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleChangePassword = async () => {
    if (!validatePasswordForm()) return;

    setIsChangingPassword(true);
    try {
      await apiClient.put(`/users/${user?.id}/password`, {
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
      });

      toast.success("Password changed successfully!");
      setIsPasswordDialogOpen(false);
      setPasswordForm({
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
      });
      setPasswordErrors({});
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Failed to change password");
    } finally {
      setIsChangingPassword(false);
    }
  };

  // ==================== HELPERS ====================
  const getAvatarColor = () => {
    const role = user?.role;
    if (role === "Admin") return "bg-red-500";
    if (role === "HR") return "bg-purple-500";
    if (role === "Manager") return "bg-blue-500";
    return "bg-green-500";
  };

  const getRoleColor = () => {
    const role = user?.role;
    if (role === "Admin")
      return "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300";
    if (role === "HR")
      return "bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300";
    if (role === "Manager")
      return "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300";
    return "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300";
  };

  return (
    <div className="mx-auto w-full max-w-4xl min-w-0 space-y-5 overflow-x-hidden pb-6">
      {/* Header */}
      <PageHeader
        title="Profile & Settings"
        badge={user?.role || undefined}
        badgeTone="emerald"
        description="Manage your profile, workspaces, appearance, security, and notifications."
      />

      {/* ==================== PROFILE CARD ==================== */}
      <SurfaceCard className="overflow-hidden">
        <CardHeader className="border-b border-border bg-muted/30 px-4 py-4 sm:px-6">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <User className="h-4 w-4 text-primary" />
            Profile Information
          </CardTitle>
          <CardDescription>
            Your personal information and account details
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6 p-4 sm:p-6">
          {/* Avatar Section */}
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-6">
            <div className="relative shrink-0">
              <UserAvatar
                name={user?.name}
                avatar={user?.avatar}
                initials={user?.avatarInitials}
                size="2xl"
                fallbackClassName={`${getAvatarColor()} text-white`}
              />
              <Button
                type="button"
                size="icon"
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingAvatar || isRemovingAvatar}
                className="absolute -right-1 -bottom-1 h-9 w-9 cursor-pointer rounded-full bg-background shadow-sm sm:h-8 sm:w-8"
                title={user?.avatar ? "Change profile picture" : "Upload profile picture"}
                aria-label={user?.avatar ? "Change profile picture" : "Upload profile picture"}
              >
                <Camera className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleAvatarFileSelected}
                className="hidden"
              />
            </div>
            <div className="min-w-0 space-y-2.5">
              <div>
                <h3 className="break-words text-lg font-semibold text-foreground">
                  {user?.name || "User"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  JPG, PNG, or WebP · Max 2 MB · Cropped to square (512×512)
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploadingAvatar || isRemovingAvatar}
                  className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[36px]"
                >
                  <Upload className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                  {user?.avatar ? "Change Picture" : "Upload Picture"}
                </Button>
                {user?.avatar ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirmRemoveOpen(true)}
                    disabled={isUploadingAvatar || isRemovingAvatar}
                    className="min-h-[44px] cursor-pointer gap-1.5 text-destructive hover:text-destructive sm:min-h-[36px]"
                  >
                    {isRemovingAvatar ? (
                      <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none sm:h-3.5 sm:w-3.5" />
                    ) : (
                      <Trash2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                    )}
                    Remove
                  </Button>
                ) : null}
              </div>
            </div>
          </div>

          <AvatarCropDialog
            open={isCropOpen}
            file={cropFile}
            isUploading={isUploadingAvatar}
            onCancel={() => {
              setIsCropOpen(false);
              setCropFile(null);
            }}
            onConfirm={handleConfirmAvatarCrop}
          />

          <AlertDialog
            open={confirmRemoveOpen}
            onOpenChange={setConfirmRemoveOpen}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Remove profile picture?</AlertDialogTitle>
                <AlertDialogDescription>
                  Your picture will be deleted and replaced with your initials.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel
                  disabled={isRemovingAvatar}
                  className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
                >
                  Cancel
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={(e) => {
                    e.preventDefault();
                    void handleRemoveAvatar();
                  }}
                  disabled={isRemovingAvatar}
                  className="min-h-[44px] cursor-pointer bg-destructive text-white hover:bg-destructive/90 sm:min-h-[36px]"
                >
                  {isRemovingAvatar ? "Removing..." : "Remove"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <Separator />

          {/* Info Grid */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                <User className="h-3.5 w-3.5" />
                Full Name
              </Label>
              <Input
                value={user?.name || ""}
                disabled
                className="min-h-[44px] bg-muted/50 sm:min-h-[38px]"
              />
              <p className="text-[11px] text-muted-foreground">
                Cannot be changed
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                <Mail className="h-3.5 w-3.5" />
                Email Address
              </Label>
              <Input
                value={user?.email || ""}
                disabled
                className="min-h-[44px] bg-muted/50 sm:min-h-[38px]"
              />
              <p className="text-[11px] text-muted-foreground">
                Cannot be changed
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                <Phone className="h-3.5 w-3.5" />
                Phone Number
              </Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    setPhoneError("");
                  }}
                  placeholder="+91 **********"
                  className={`min-h-[44px] sm:min-h-[38px] ${phoneError ? "border-rose-500" : ""}`}
                />
                <Button
                  onClick={handleUpdatePhone}
                  disabled={isSavingPhone}
                  size="sm"
                  className="min-h-[44px] shrink-0 cursor-pointer px-4 sm:min-h-[38px]"
                >
                  {isSavingPhone ? (
                    <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                  ) : (
                    "Save"
                  )}
                </Button>
              </div>
              {phoneError && (
                <p className="text-xs text-rose-600 dark:text-rose-400">
                  {phoneError}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                <Building2 className="h-3.5 w-3.5" />
                Team
              </Label>
              <Input
                value={user?.team || "Not assigned"}
                disabled
                className="min-h-[44px] bg-muted/50 sm:min-h-[38px]"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                <Shield className="h-3.5 w-3.5" />
                Role
              </Label>
              <div className="flex items-center gap-2 pt-0.5">
                <Badge className={getRoleColor()}>{user?.role || "N/A"}</Badge>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Account Status
              </Label>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <CheckCircle2 className="mr-1 h-3 w-3" />
                  Active
                </Badge>
                {user?.emailVerified && (
                  <Badge
                    variant="outline"
                    className="border-emerald-200 bg-emerald-50 text-xs text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                  >
                    Email Verified
                  </Badge>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </SurfaceCard>

      {/* ==================== WORKSPACES CARD ==================== */}
      {workspaces.length > 1 && (
        <SurfaceCard className="overflow-hidden">
          <CardHeader className="border-b border-border bg-muted/30 px-4 py-4 sm:px-6">
            <CardTitle className="flex items-center gap-2 text-base font-semibold">
              <Building2 className="h-4 w-4 text-primary" />
              Your Workspaces
            </CardTitle>
            <CardDescription>
              You are a member of {workspaces.length} workspaces. Switch between
              them anytime.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 sm:p-6">
            <div className="space-y-2.5">
              {workspaces.map((ws) => {
                const isActive = ws.workspaceId === currentWorkspaceId;
                const isSwitching = switchingWorkspace === ws.workspaceId;

                return (
                  <div
                    key={ws.workspaceId}
                    className={`flex flex-col gap-3 rounded-xl border p-3.5 transition-colors motion-reduce:transition-none sm:flex-row sm:items-center sm:justify-between ${
                      isActive
                        ? "border-primary/50 bg-emerald-50/50 dark:bg-emerald-950/20"
                        : "border-border hover:bg-muted/40"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                        <Building2 className="h-5 w-5 text-primary" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate font-medium text-foreground">
                            {ws.workspaceName}
                          </p>
                          {isActive && (
                            <Badge className="gap-1 bg-emerald-100 text-xs text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                              <Check className="h-3 w-3" />
                              Current
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Role: {ws.roleName}
                        </p>
                      </div>
                    </div>

                    {!isActive && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          handleSwitchWorkspace(
                            ws.workspaceId,
                            ws.workspaceName,
                          )
                        }
                        disabled={isSwitching}
                        className="min-h-[44px] w-full shrink-0 cursor-pointer gap-1.5 sm:min-h-[36px] sm:w-auto"
                      >
                        {isSwitching ? (
                          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                        ) : (
                          <ArrowRight className="h-4 w-4" />
                        )}
                        Switch
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </SurfaceCard>
      )}

      {/* ==================== APPEARANCE CARD ==================== */}
      <SurfaceCard className="overflow-hidden">
        <CardHeader className="border-b border-border bg-muted/30 px-4 py-4 sm:px-6">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <Palette className="h-4 w-4 text-primary" />
            Appearance
          </CardTitle>
          <CardDescription>
            Choose how TaskFlow looks for you on this device
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-6">
          <div className="grid max-w-md grid-cols-1 gap-2.5 sm:grid-cols-3">
            {(
              [
                { id: "light", label: "Light", icon: Sun },
                { id: "dark", label: "Dark", icon: Moon },
                { id: "system", label: "System", icon: Monitor },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = theme === id;
              return (
                <Button
                  key={id}
                  type="button"
                  variant={active ? "default" : "outline"}
                  onClick={() => setTheme(id)}
                  className="min-h-[44px] cursor-pointer justify-center gap-2 sm:min-h-[38px]"
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </Button>
              );
            })}
          </div>
        </CardContent>
      </SurfaceCard>

      {/* ==================== SECURITY CARD ==================== */}
      <SurfaceCard className="overflow-hidden">
        <CardHeader className="border-b border-border bg-muted/30 px-4 py-4 sm:px-6">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <Key className="h-4 w-4 text-primary" />
            Security
          </CardTitle>
          <CardDescription>
            Manage your password and account security
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 p-4 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium text-foreground">Password</p>
              <p className="text-sm text-muted-foreground">
                Change your login password regularly
              </p>
            </div>
            <Dialog
              open={isPasswordDialogOpen}
              onOpenChange={setIsPasswordDialogOpen}
            >
              <DialogTrigger asChild>
                <Button
                  variant="outline"
                  className="min-h-[44px] w-full shrink-0 cursor-pointer gap-2 sm:min-h-[36px] sm:w-auto"
                >
                  <Key className="h-4 w-4" />
                  Change Password
                </Button>
              </DialogTrigger>
              <DialogContent className={responsiveDialogClass("sm:max-w-md")}>
                <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
                  <DialogTitle>Change Password</DialogTitle>
                  <DialogDescription>
                    Enter your current password and a new password
                  </DialogDescription>
                </DialogHeader>
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
                  <div className="space-y-1.5">
                    <Label>Current Password*</Label>
                    <Input
                      type="password"
                      value={passwordForm.currentPassword}
                      onChange={(e) => {
                        setPasswordForm({
                          ...passwordForm,
                          currentPassword: e.target.value,
                        });
                        if (passwordErrors.currentPassword)
                          setPasswordErrors({});
                      }}
                      className={`min-h-[44px] sm:min-h-[38px] ${
                        passwordErrors.currentPassword ? "border-rose-500" : ""
                      }`}
                      placeholder="••••••••"
                    />
                    {passwordErrors.currentPassword && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">
                        {passwordErrors.currentPassword}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label>New Password*</Label>
                    <Input
                      type="password"
                      value={passwordForm.newPassword}
                      onChange={(e) => {
                        setPasswordForm({
                          ...passwordForm,
                          newPassword: e.target.value,
                        });
                        if (passwordErrors.newPassword) setPasswordErrors({});
                      }}
                      className={`min-h-[44px] sm:min-h-[38px] ${
                        passwordErrors.newPassword ? "border-rose-500" : ""
                      }`}
                      placeholder="••••••••"
                    />
                    {passwordErrors.newPassword && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">
                        {passwordErrors.newPassword}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label>Confirm New Password*</Label>
                    <Input
                      type="password"
                      value={passwordForm.confirmPassword}
                      onChange={(e) => {
                        setPasswordForm({
                          ...passwordForm,
                          confirmPassword: e.target.value,
                        });
                        if (passwordErrors.confirmPassword)
                          setPasswordErrors({});
                      }}
                      className={`min-h-[44px] sm:min-h-[38px] ${
                        passwordErrors.confirmPassword ? "border-rose-500" : ""
                      }`}
                      placeholder="••••••••"
                    />
                    {passwordErrors.confirmPassword && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">
                        {passwordErrors.confirmPassword}
                      </p>
                    )}
                  </div>
                  <div className="rounded-lg bg-muted/50 p-3">
                    <p className="text-xs text-muted-foreground">
                      Password must be at least 8 characters with uppercase,
                      lowercase, and number.
                    </p>
                  </div>
                </div>
                <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-background px-4 py-3 sm:rounded-b-xl sm:px-6">
                  <Button
                    variant="outline"
                    onClick={() => setIsPasswordDialogOpen(false)}
                    disabled={isChangingPassword}
                    className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={handleChangePassword}
                    disabled={isChangingPassword}
                    className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
                  >
                    {isChangingPassword ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
                    ) : null}
                    {isChangingPassword ? "Changing..." : "Change Password"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
          <Separator />
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Clock className="h-4 w-4 shrink-0" />
            <span>
              Last login:{" "}
              {user?.lastLoginAt
                ? new Date(user.lastLoginAt).toLocaleString()
                : "Unknown"}
            </span>
          </div>
        </CardContent>
      </SurfaceCard>

      {/* ==================== QUICK LINKS: LEAVE & REIMBURSEMENT ==================== */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SurfaceCard className="flex flex-col justify-between p-4 sm:p-5">
          <div className="space-y-1">
            <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <FileText className="h-4 w-4 text-primary" />
              Leave Management
            </h3>
            <p className="text-sm text-muted-foreground">
              View your leave balance and apply for time off.
            </p>
          </div>
          <div className="pt-4">
            <Button
              className="min-h-[44px] w-full cursor-pointer gap-2 sm:min-h-[36px] sm:w-auto"
              onClick={() => navigate("/dashboard/leaves")}
              variant="secondary"
            >
              <FileText className="h-4 w-4" />
              Apply leave
            </Button>
          </div>
        </SurfaceCard>

        <SurfaceCard className="flex flex-col justify-between p-4 sm:p-5">
          <div className="space-y-1">
            <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <Receipt className="h-4 w-4 text-primary" />
              Reimbursement
            </h3>
            <p className="text-sm text-muted-foreground">
              Submit claims for company-related expenses paid out of pocket.
            </p>
          </div>
          <div className="pt-4">
            <Button
              className="min-h-[44px] w-full cursor-pointer gap-2 sm:min-h-[36px] sm:w-auto"
              onClick={() => navigate("/dashboard/claim-reimbursement")}
              variant="secondary"
            >
              <Receipt className="h-4 w-4" />
              File a Claim
            </Button>
          </div>
        </SurfaceCard>
      </div>

      {/* ==================== NOTIFICATION PREFERENCES ==================== */}
      <div id="notifications" className="scroll-mt-6">
        <SurfaceCard className="overflow-hidden">
          <button
            type="button"
            onClick={() => setNotificationsOpen((prev) => !prev)}
            aria-expanded={notificationsOpen}
            aria-controls="profile-notifications-panel"
            className="flex min-h-[56px] w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-6"
          >
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Bell className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-semibold text-foreground">
                    Notification Preferences
                  </span>
                  {unreadCount > 0 && (
                    <Badge
                      variant="secondary"
                      className="bg-primary/15 text-primary text-[11px] font-semibold tabular-nums"
                    >
                      {unreadCount > 99 ? "99+" : unreadCount} unread
                    </Badge>
                  )}
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  In-app alerts, email frequency &amp; daily digest schedule
                </p>
              </div>
            </div>
            <ChevronDown
              className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none ${
                notificationsOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {notificationsOpen && (
            <div
              id="profile-notifications-panel"
              role="region"
              aria-label="Notification preferences"
              tabIndex={0}
              className="max-h-[420px] overflow-y-auto overscroll-contain touch-pan-y border-t border-border/70 p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:max-h-[480px] sm:p-6"
            >
              <div className="mb-4 flex items-center justify-end">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => navigate("/dashboard/notifications")}
                  className="min-h-[44px] w-full cursor-pointer gap-1.5 sm:min-h-[34px] sm:w-auto"
                >
                  View notifications
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
              <NotificationPreferences embedded />
            </div>
          )}
        </SurfaceCard>
      </div>

      {/* ==================== CONNECTED AI APPS (MCP) ==================== */}
      <div id="ai-apps" className="scroll-mt-6">
        <ConnectedAiApps />
      </div>

      {/* ==================== DANGER ZONE ==================== */}
      <SurfaceCard className="overflow-hidden border-rose-200 dark:border-rose-900/70">
        <CardHeader className="border-b border-rose-200/70 bg-rose-50/40 px-4 py-4 dark:border-rose-900/50 dark:bg-rose-950/20 sm:px-6">
          <CardTitle className="flex items-center gap-2 text-base font-semibold text-rose-600 dark:text-rose-400">
            <LogOut className="h-4 w-4" />
            Session
          </CardTitle>
          <CardDescription>
            Sign out of your TaskFlow account on this device
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-6">
          <Button
            variant="destructive"
            onClick={async () => {
              await logout();
              toast.success("Logged out successfully");
              window.location.href = "/";
            }}
            className="min-h-[44px] w-full cursor-pointer gap-2 sm:min-h-[36px] sm:w-auto"
          >
            <LogOut className="h-4 w-4" />
            Logout
          </Button>
        </CardContent>
      </SurfaceCard>
    </div>
  );
}

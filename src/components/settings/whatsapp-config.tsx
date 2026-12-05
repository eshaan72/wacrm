
'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { toast } from 'sonner';
import {
  Eye,
  EyeOff,
  Copy,
  CheckCircle2,
  XCircle,
  Loader2,
  ExternalLink,
  Zap,
  AlertTriangle,
  RotateCcw,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Switch } from '@/components/ui/switch';
import { SettingsPanelHead } from './settings-panel-head';
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from '@/components/ui/accordion';
import type { WhatsAppConfig as WhatsAppConfigType } from '@/types';

const MASKED_TOKEN = '••••••••••••••••';

type ConnectionStatus = 'connected' | 'disconnected' | 'unknown';
type WhatsAppChannelMode = 'manual' | 'api';
type ResetReason = 'token_corrupted' | 'meta_api_error' | null;

const META_ID_RE = /^\d+$/;

type MetaErrorMeta = {
  code: number | null;
  subcode: number | null;
  fbtrace_id: string | null;
  step: string;
  field?: string | null;
  message?: string | null;
};

type MetaFailure = {
  message: string;
  meta: MetaErrorMeta | null;
};

type WabaSubscription = {
  checked: boolean;
  subscribed: boolean | null;
  app_id_match: boolean | null;
  error?: string;
};

export function WhatsAppConfig() {
  const t = useTranslations('Settings.whatsapp');
  const supabase = createClient();

  const {
    user,
    accountId,
    loading: authLoading,
    profileLoading,
    canEditSettings,
  } = useAuth();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [config, setConfig] = useState<WhatsAppConfigType | null>(null);

  const [channelMode, setChannelMode] =
    useState<WhatsAppChannelMode>('manual');
  const [savingChannelMode, setSavingChannelMode] = useState(false);
  const [channelModeError, setChannelModeError] = useState(false);

  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>('unknown');
  const [resetReason, setResetReason] = useState<ResetReason>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [statusMeta, setStatusMeta] = useState<MetaErrorMeta | null>(null);
  const [saveFailure, setSaveFailure] = useState<MetaFailure | null>(null);
  const [wabaSubscription, setWabaSubscription] =
    useState<WabaSubscription | null>(null);

  const loadedAccountIdRef = useRef<string | null>(null);

  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [wabaId, setWabaId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [verifyToken, setVerifyToken] = useState('');
  const [pin, setPin] = useState('');
  const [tokenEdited, setTokenEdited] = useState(false);
  const [verifyEdited, setVerifyEdited] = useState(false);

  const [mirrorMedia, setMirrorMedia] = useState(true);
  const [savingMirror, setSavingMirror] = useState(false);

  const isRegistered = Boolean(config?.registered_at);
  const lastRegistrationError = config?.last_registration_error ?? null;

  const [verifyingRegistration, setVerifyingRegistration] = useState(false);

  type RegistrationProbe = {
    live: boolean;
    checks: Record<string, boolean | null>;
    errors?: string[];
    last_registration_error?: string | null;
    registered_at?: string | null;
    subscribed_apps_at?: string | null;
  };

  const [registrationProbe, setRegistrationProbe] =
    useState<RegistrationProbe | null>(null);

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/whatsapp/webhook`
      : '';

  const fetchConfig = useCallback(
    async (acctId: string) => {
      setLoading(true);

      try {
        // Load the account's selected WhatsApp mode first.
        const { data: modeData, error: modeError } = await supabase
          .from('whatsapp_channel_settings')
          .select('mode')
          .eq('account_id', acctId)
          .maybeSingle();

        const resolvedMode: WhatsAppChannelMode =
          !modeError && modeData?.mode === 'api' ? 'api' : 'manual';

        setChannelMode(resolvedMode);
        setChannelModeError(Boolean(modeError));

        if (modeError) {
          console.error(
            'Failed to load WhatsApp channel mode:',
            modeError
          );
        }

        // Load the saved WhatsApp configuration for this account.
        const { data, error } = await supabase
          .from('whatsapp_config')
          .select('*')
          .eq('account_id', acctId)
          .maybeSingle();

        if (error) {
          console.error('Failed to load config row:', error);
        }

        if (data) {
          setConfig(data);
          setPhoneNumberId(data.phone_number_id || '');
          setWabaId(data.waba_id || '');
          setAccessToken(MASKED_TOKEN);
          setVerifyToken(data.verify_token ? MASKED_TOKEN : '');
          setVerifyEdited(false);
          setPin('');
          setTokenEdited(false);
          setMirrorMedia(data.mirror_inbound_media !== false);
        } else {
          setConfig(null);
          setPhoneNumberId('');
          setWabaId('');
          setAccessToken('');
          setVerifyToken('');
          setPin('');
          setTokenEdited(false);
          setVerifyEdited(false);
          setMirrorMedia(true);
        }

        setRegistrationProbe(null);

        // Manual mode must never contact Meta.
        if (resolvedMode === 'manual') {
          setConnectionStatus('unknown');
          setResetReason(null);
          setStatusMessage('');
          setStatusMeta(null);
          setWabaSubscription(null);
        } else if (data) {
          // API mode: check the existing saved configuration.
          try {
            const res = await fetch('/api/whatsapp/config', {
              method: 'GET',
            });

            const payload = await res.json();

            if (payload.connected) {
              setConnectionStatus('connected');
              setResetReason(null);
              setStatusMessage('');
              setStatusMeta(null);
              setWabaSubscription(payload.waba_subscription ?? null);
            } else {
              setConnectionStatus('disconnected');
              setResetReason(
                payload.needs_reset
                  ? 'token_corrupted'
                  : payload.reason === 'meta_api_error'
                    ? 'meta_api_error'
                    : null
              );
              setStatusMessage(payload.message || '');
              setStatusMeta(payload.meta ?? null);
              setWabaSubscription(null);
            }
          } catch (err) {
            console.error('Health check failed:', err);
            setConnectionStatus('disconnected');
            setWabaSubscription(null);
          }
        } else {
          setConnectionStatus('disconnected');
          setResetReason(null);
          setStatusMessage('');
          setStatusMeta(null);
          setWabaSubscription(null);
        }
      } catch (err) {
        console.error('fetchConfig error:', err);
        toast.error(t('loadFailed'));
      } finally {
        setLoading(false);
      }
    },
    [supabase, t]
  );

  useEffect(() => {
    if (authLoading || profileLoading) return;

    if (!user || !accountId) {
      loadedAccountIdRef.current = null;
      setLoading(false);
      return;
    }

    if (loadedAccountIdRef.current === accountId) return;

    loadedAccountIdRef.current = accountId;
    fetchConfig(accountId);
  }, [
    authLoading,
    profileLoading,
    user?.id,
    accountId,
    fetchConfig,
  ]);

  // Change the CRM's WhatsApp operating mode.
  // This does not delete credentials or disconnect/migrate a number.
  async function handleChangeChannelMode(nextMode: WhatsAppChannelMode) {
    if (
      !canEditSettings ||
      !accountId ||
      savingChannelMode ||
      nextMode === channelMode
    ) {
      return;
    }

    const previousMode = channelMode;

    setSavingChannelMode(true);

    try {
      const { error } = await supabase
        .from('whatsapp_channel_settings')
        .upsert(
          {
            account_id: accountId,
            mode: nextMode,
          },
          {
            onConflict: 'account_id',
          }
        );

      if (error) {
        throw new Error(error.message);
      }

      setChannelMode(nextMode);
      setChannelModeError(false);
      setSaveFailure(null);

      if (nextMode === 'manual') {
        // Do not call Meta when switching to Manual mode.
        setConnectionStatus('unknown');
        setResetReason(null);
        setStatusMessage('');
        setStatusMeta(null);
        setWabaSubscription(null);
        setRegistrationProbe(null);

        toast.success('Manual WhatsApp mode enabled');
      } else {
        toast.success('WhatsApp API mode enabled');
        // Reload saved configuration and verify it in API mode.
        await fetchConfig(accountId);
      }
    } catch (error) {
      console.error('Failed to change WhatsApp channel mode:', error);
      setChannelMode(previousMode);
      toast.error('Could not change WhatsApp mode. Please try again.');
    } finally {
      setSavingChannelMode(false);
    }
  }

  async function handleToggleMirrorMedia(next: boolean) {
    if (
      channelMode !== 'api' ||
      !config ||
      !accountId ||
      savingMirror
    ) {
      return;
    }

    const previous = mirrorMedia;
    setMirrorMedia(next);
    setSavingMirror(true);

    try {
      const { error } = await supabase
        .from('whatsapp_config')
        .update({ mirror_inbound_media: next })
        .eq('account_id', accountId);

      if (error) throw new Error(error.message);

      setConfig({
        ...config,
        mirror_inbound_media: next,
      });
    } catch (error) {
      console.error(
        'Failed to update media retention setting:',
        error
      );
      setMirrorMedia(previous);
      toast.error(t('mirrorInboundSaveFailed'));
    } finally {
      setSavingMirror(false);
    }
  }

  async function handleSave() {
    if (channelMode !== 'api') {
      toast.error('Switch to API mode before saving API credentials.');
      return;
    }

    if (!canEditSettings) return;

    if (!phoneNumberId.trim()) {
      toast.error(t('phoneNumberIdRequired'));
      return;
    }

    if (!META_ID_RE.test(phoneNumberId.trim())) {
      toast.error(t('phoneNumberIdNotNumeric'));
      return;
    }

    if (wabaId.trim() && !META_ID_RE.test(wabaId.trim())) {
      toast.error(t('wabaIdNotNumeric'));
      return;
    }

    if (!config && (!accessToken.trim() || !tokenEdited)) {
      toast.error(t('accessTokenRequired'));
      return;
    }

    try {
      setSaving(true);

      const payload: Record<string, unknown> = {
        phone_number_id: phoneNumberId.trim(),
        waba_id: wabaId.trim() || null,
        ...(verifyEdited &&
        verifyToken.trim() &&
        verifyToken.trim() !== MASKED_TOKEN
          ? { verify_token: verifyToken.trim() }
          : {}),
        pin: pin.trim() || null,
      };

      if (
        tokenEdited &&
        accessToken !== MASKED_TOKEN &&
        accessToken.trim()
      ) {
        payload.access_token = accessToken.trim();
      } else if (config) {
        toast.error(t('reenterAccessToken'));
        setSaving(false);
        return;
      }

      const res = await fetch('/api/whatsapp/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        setSaveFailure({
          message: data.error || t('saveFailed'),
          meta: data.meta ?? null,
        });

        toast.error(data.error || t('saveFailed'), {
          duration: 10000,
        });

        setSaving(false);
        return;
      }

      setSaveFailure(null);

      if (data.registered === false && data.registration_error) {
        setSaveFailure({
          message: t('savedButRegistrationFailed', {
            error: data.registration_error,
          }),
          meta: data.meta ?? null,
        });

        toast.error(
          t('savedButRegistrationFailed', {
            error: data.registration_error,
          }),
          {
            duration: 12000,
          }
        );
      } else if (data.registration_skipped) {
        toast.success(t('savedRegistrationSkipped'), {
          duration: 10000,
        });
        setPin('');
      } else {
        toast.success(
          data.phone_info?.verified_name
            ? t('liveWithName', {
                name: data.phone_info.verified_name,
              })
            : t('connectedGeneric')
        );

        setPin('');
      }

      if (accountId) {
        await fetchConfig(accountId);
      }
    } catch (err) {
      console.error('Save error:', err);
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection() {
    if (channelMode !== 'api' || !config) return;

    try {
      setTesting(true);

      const res = await fetch('/api/whatsapp/config', {
        method: 'GET',
      });

      const payload = await res.json();

      if (payload.connected) {
        setConnectionStatus('connected');
        setResetReason(null);
        setStatusMessage('');
        setStatusMeta(null);
        setWabaSubscription(payload.waba_subscription ?? null);

        toast.success(
          payload.phone_info?.verified_name
            ? t('connectedTo', {
                name: payload.phone_info.verified_name,
              })
            : t('apiConnectionOk')
        );
      } else {
        setConnectionStatus('disconnected');
        setResetReason(
          payload.needs_reset
            ? 'token_corrupted'
            : payload.reason === 'meta_api_error'
              ? 'meta_api_error'
              : null
        );
        setStatusMessage(payload.message || '');
        setStatusMeta(payload.meta ?? null);
        setWabaSubscription(null);

        toast.error(
          payload.message || t('apiConnectionFailed'),
          {
            duration: 10000,
          }
        );
      }
    } catch (err) {
      console.error('Test connection error:', err);
      setConnectionStatus('disconnected');
      toast.error(t('connectionTestFailed'));
    } finally {
      setTesting(false);
    }
  }

  async function handleVerifyRegistration() {
    if (channelMode !== 'api' || !config) return;

    setVerifyingRegistration(true);
    setRegistrationProbe(null);

    try {
      const res = await fetch(
        '/api/whatsapp/config/verify-registration',
        {
          method: 'GET',
        }
      );

      const data = (await res.json()) as RegistrationProbe;
      setRegistrationProbe(data);

      if (data.live) {
        toast.success(t('fullyWired'));
      } else {
        toast.error(t('notFullyRegistered'), {
          duration: 8000,
        });
      }

      if (accountId) {
        await fetchConfig(accountId);
      }
    } catch (err) {
      console.error('verify-registration failed:', err);
      toast.error(t('verifyEndpointUnreachable'));
    } finally {
      setVerifyingRegistration(false);
    }
  }

  async function handleReset() {
    if (channelMode !== 'api' || !config || !canEditSettings) {
      return;
    }

    if (!confirm(t('resetConfirm'))) {
      return;
    }

    try {
      setResetting(true);

      const res = await fetch('/api/whatsapp/config', {
        method: 'DELETE',
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || t('resetFailed'));
        return;
      }

      toast.success(t('resetDone'));

      setConfig(null);
      setPhoneNumberId('');
      setWabaId('');
      setAccessToken('');
      setVerifyToken('');
      setTokenEdited(false);
      setVerifyEdited(false);
      setConnectionStatus('disconnected');
      setResetReason(null);
      setStatusMessage('');
      setStatusMeta(null);
      setSaveFailure(null);
      setWabaSubscription(null);
    } catch (err) {
      console.error('Reset error:', err);
      toast.error(t('resetFailed'));
    } finally {
      setResetting(false);
    }
  }

  function handleCopyWebhookUrl() {
    navigator.clipboard.writeText(webhookUrl);
    toast.success(t('webhookCopied'));
  }

  if (loading) {
    return (
      <section className="animate-in fade-in-50 duration-200">
        <SettingsPanelHead
          title={t('title')}
          description={t('description')}
        />

        <div className="flex items-center justify-center py-12">
          <Loader2 className="size-6 animate-spin text-primary" />
        </div>
      </section>
    );
  }

  const showResetBanner = resetReason === 'token_corrupted';

  const renderMetaDetails = (meta: MetaErrorMeta) => (
    <div className="mt-2 space-y-0.5 break-all text-[11px] leading-relaxed text-muted-foreground">
      <p>
        {t('metaErrorStep')}: <code>{meta.step}</code>
        {meta.code !== null && meta.code !== undefined && (
          <>
            {' · '}
            {t('metaErrorCode')}:{' '}
            <code>
              {meta.code}
              {meta.subcode !== null && meta.subcode !== undefined
                ? `/${meta.subcode}`
                : ''}
            </code>
          </>
        )}
        {meta.fbtrace_id && (
          <>
            {' · '}
            {t('metaErrorTrace')}: <code>{meta.fbtrace_id}</code>
          </>
        )}
      </p>

      {meta.message && (
        <p>
          {t('metaErrorMessage')}: {meta.message}
        </p>
      )}

      <p>{t('metaErrorDetailsHint')}</p>
    </div>
  );

  return (
    <section className="animate-in fade-in-50 duration-200">
      <SettingsPanelHead
        title={t('title')}
        description={t('description')}
      />

      {/* WhatsApp operating mode */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-foreground">
            WhatsApp operating mode
          </CardTitle>
          <CardDescription className="text-muted-foreground">
            Choose how Fashion Bay CRM handles WhatsApp communication.
            Changing this setting does not delete your saved API credentials
            or disconnect or migrate your WhatsApp number.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant={channelMode === 'manual' ? 'default' : 'outline'}
              onClick={() => handleChangeChannelMode('manual')}
              disabled={
                !canEditSettings ||
                savingChannelMode ||
                channelMode === 'manual'
              }
            >
              Manual mode
            </Button>

            <Button
              type="button"
              variant={channelMode === 'api' ? 'default' : 'outline'}
              onClick={() => handleChangeChannelMode('api')}
              disabled={
                !canEditSettings ||
                savingChannelMode ||
                channelMode === 'api'
              }
            >
              API mode
            </Button>

            {savingChannelMode && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                Saving mode...
              </div>
            )}
          </div>

          {channelModeError && (
            <Alert className="border-amber-700/50 bg-amber-950/30">
              <AlertTriangle className="size-4 text-amber-400" />
              <AlertTitle className="text-amber-200">
                Could not load WhatsApp mode
              </AlertTitle>
              <AlertDescription className="text-amber-100/80">
                The saved mode could not be read. Refresh the page before
                changing this setting.
              </AlertDescription>
            </Alert>
          )}

          <div className="rounded-md border border-border bg-muted/40 p-3">
            {channelMode === 'manual' ? (
              <div className="space-y-1">
                <p className="font-medium text-foreground">
                  Manual mode is active
                </p>
                <p className="text-sm text-muted-foreground">
                  Use the WhatsApp Business app to contact customers.
                  The CRM can prepare customer messages and click-to-chat
                  links, but it will not automatically send messages,
                  synchronize WhatsApp chats, or run bulk campaigns.
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                <p className="font-medium text-foreground">
                  API mode is active
                </p>
                <p className="text-sm text-muted-foreground">
                  WhatsApp Cloud API features are available when valid
                  credentials and Meta registration are configured.
                </p>
              </div>
            )}
          </div>

          {!canEditSettings && (
            <p className="text-xs text-muted-foreground">
              Only account administrators can change the WhatsApp mode.
            </p>
          )}
        </CardContent>
      </Card>

      {channelMode === 'manual' ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-foreground">
              Manual WhatsApp workflow
            </CardTitle>
            <CardDescription className="text-muted-foreground">
              Your CRM is currently set up to work without connecting
              WhatsApp Cloud API.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              You can continue using the WhatsApp Business app on your
              existing phone.
            </p>
            <ul className="list-disc space-y-2 pl-5">
              <li>
                Prepare customer messages inside the CRM.
              </li>
              <li>
                Open individual WhatsApp conversations using click-to-chat.
              </li>
              <li>
                Track manual follow-ups and customer activity in the CRM.
              </li>
              <li>
                Prepare campaign lists without automatic bulk sending.
              </li>
            </ul>
            <p>
              No WhatsApp number migration or API connection is required
              for this mode.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
          {/* Main API configuration */}
          <div className="space-y-6">
            {showResetBanner && (
              <Alert className="border-amber-600/40 bg-amber-950/40">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-400" />

                  <div className="flex-1">
                    <AlertTitle className="mb-1 text-amber-200">
                      {t('tokenCorrupted')}
                    </AlertTitle>

                    <AlertDescription className="text-sm text-amber-100/80">
                      {statusMessage}
                    </AlertDescription>

                    <Button
                      onClick={handleReset}
                      disabled={resetting || !canEditSettings}
                      size="sm"
                      className="mt-3 bg-amber-600 text-white hover:bg-amber-700"
                    >
                      {resetting ? (
                        <>
                          <Loader2 className="size-4 animate-spin" />
                          {t('resetting')}
                        </>
                      ) : (
                        <>
                          <RotateCcw className="size-4" />
                          {t('resetConfig')}
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </Alert>
            )}

            {saveFailure && (
              <Alert className="border-red-700/50 bg-red-950/30">
                <div className="flex items-start gap-3">
                  <XCircle className="mt-0.5 size-5 shrink-0 text-red-400" />

                  <div className="min-w-0 flex-1">
                    <AlertTitle className="mb-1 text-red-200">
                      {t('lastSaveFailed')}
                    </AlertTitle>

                    <AlertDescription className="text-sm text-red-100/80">
                      {saveFailure.message}
                    </AlertDescription>

                    {saveFailure.meta &&
                      renderMetaDetails(saveFailure.meta)}
                  </div>
                </div>
              </Alert>
            )}

            {/* API connection status */}
            <Alert className="border-border bg-card">
              <div className="flex items-center gap-2">
                {connectionStatus === 'connected' ? (
                  <CheckCircle2 className="size-4 text-primary" />
                ) : (
                  <XCircle className="size-4 text-red-500" />
                )}

                <AlertTitle className="mb-0 text-foreground">
                  {connectionStatus === 'connected'
                    ? t('credentialsValid')
                    : t('notConnected')}
                </AlertTitle>
              </div>

              <AlertDescription className="text-muted-foreground">
                {connectionStatus === 'connected'
                  ? t('connectedDesc')
                  : statusMessage || t('notConnectedDesc')}
              </AlertDescription>

              {connectionStatus === 'connected' &&
                wabaSubscription?.checked && (
                  <p
                    className={
                      'mt-1 text-xs ' +
                      (wabaSubscription.subscribed === false
                        ? 'text-amber-300'
                        : 'text-muted-foreground')
                    }
                  >
                    {wabaSubscription.subscribed === false
                      ? t('wabaNotSubscribed')
                      : wabaSubscription.subscribed === true
                        ? t('wabaSubscribed')
                        : wabaSubscription.error}
                  </p>
                )}

              {connectionStatus !== 'connected' &&
                statusMeta &&
                renderMetaDetails(statusMeta)}
            </Alert>

            {/* Meta registration status */}
            {config && (
              <Alert
                className={
                  isRegistered
                    ? 'border-emerald-700/50 bg-emerald-950/30'
                    : 'border-amber-700/50 bg-amber-950/30'
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {isRegistered ? (
                      <CheckCircle2 className="size-4 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="size-4 text-amber-400" />
                    )}

                    <AlertTitle
                      className={
                        'mb-0 ' +
                        (isRegistered
                          ? 'text-emerald-200'
                          : 'text-amber-200')
                      }
                    >
                      {isRegistered
                        ? t('registered')
                        : t('notRegistered')}
                    </AlertTitle>
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleVerifyRegistration}
                    disabled={verifyingRegistration || !canEditSettings}
                    className="h-7 border-border bg-transparent text-foreground hover:bg-muted"
                  >
                    {verifyingRegistration ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Zap className="size-3.5" />
                    )}
                    {t('verifyWithMeta')}
                  </Button>
                </div>

                <AlertDescription className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  {isRegistered ? (
                    <span
                      dangerouslySetInnerHTML={{
                        __html: t('subscribedSince', {
                          date: config.registered_at
                            ? new Date(
                                config.registered_at
                              ).toLocaleString()
                            : t('unknownDate'),
                        }),
                      }}
                    />
                  ) : lastRegistrationError ? (
                    <>
                      {t('lastAttemptFailed')}
                      <span className="text-red-300">
                        &quot;{lastRegistrationError}&quot;
                      </span>
                      . {t('retryHint')}
                    </>
                  ) : (
                    <>{t('noRegistrationHint')}</>
                  )}
                </AlertDescription>

                {registrationProbe && (
                  <div className="mt-3 space-y-1.5 rounded border border-border bg-card/60 px-3 py-2 text-[11px]">
                    <p className="font-medium text-foreground">
                      {t('diagnosticLastRun')}{' '}
                      <span
                        className={
                          registrationProbe.live
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                        }
                      >
                        {registrationProbe.live
                          ? t('live')
                          : t('notLive')}
                      </span>
                    </p>

                    <ul className="space-y-0.5 text-muted-foreground">
                      {Object.entries(
                        registrationProbe.checks
                      ).map(([k, v]) => (
                        <li
                          key={k}
                          className="flex items-center gap-1.5"
                        >
                          {v === true ? (
                            <CheckCircle2 className="size-3 shrink-0 text-emerald-400" />
                          ) : v === false ? (
                            <XCircle className="size-3 shrink-0 text-red-400" />
                          ) : (
                            <span className="size-3 shrink-0 rounded-full border border-border" />
                          )}

                          <code className="text-muted-foreground">
                            {k}
                          </code>
                        </li>
                      ))}
                    </ul>

                    {(registrationProbe.errors ?? []).length > 0 && (
                      <ul className="space-y-0.5 pt-1 text-red-300">
                        {registrationProbe.errors?.map((e, i) => (
                          <li key={i}>• {e}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </Alert>
            )}

            {/* API credentials */}
            <Card>
              <CardHeader>
                <CardTitle className="text-foreground">
                  {t('apiCredentialsTitle')}
                </CardTitle>
                <CardDescription className="text-muted-foreground">
                  {t('apiCredentialsDesc')}
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label className="text-muted-foreground">
                    {t('phoneNumberId')}
                  </Label>

                  <Input
                    placeholder={t('phoneNumberIdPlaceholder')}
                    value={phoneNumberId}
                    onChange={(e) =>
                      setPhoneNumberId(e.target.value)
                    }
                    disabled={!canEditSettings}
                    className="border-border bg-muted text-foreground placeholder:text-muted-foreground"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-muted-foreground">
                    {t('wabaId')}
                  </Label>

                  <Input
                    placeholder={t('wabaIdPlaceholder')}
                    value={wabaId}
                    onChange={(e) => setWabaId(e.target.value)}
                    disabled={!canEditSettings}
                    className="border-border bg-muted text-foreground placeholder:text-muted-foreground"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-muted-foreground">
                    {t('accessToken')}
                  </Label>

                  <div className="relative">
                    <Input
                      type={showToken ? 'text' : 'password'}
                      placeholder={t('accessTokenPlaceholder')}
                      value={accessToken}
                      onChange={(e) => {
                        setAccessToken(e.target.value);
                        setTokenEdited(true);
                      }}
                      onFocus={() => {
                        if (accessToken === MASKED_TOKEN) {
                          setAccessToken('');
                          setTokenEdited(true);
                        }
                      }}
                      disabled={!canEditSettings}
                      className="border-border bg-muted pr-10 text-foreground placeholder:text-muted-foreground"
                    />

                    <button
                      type="button"
                      onClick={() => setShowToken(!showToken)}
                      disabled={!canEditSettings}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {showToken ? (
                        <EyeOff className="size-4" />
                      ) : (
                        <Eye className="size-4" />
                      )}
                    </button>
                  </div>

                  {config && !tokenEdited && (
                    <p className="text-xs text-muted-foreground">
                      {t('tokenHidden')}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="text-muted-foreground">
                    {t('webhookVerifyToken')}
                  </Label>

                  <Input
                    placeholder={t('webhookVerifyTokenPlaceholder')}
                    value={verifyToken}
                    onChange={(e) => {
                      setVerifyToken(e.target.value);
                      setVerifyEdited(true);
                    }}
                    onFocus={() => {
                      if (verifyToken === MASKED_TOKEN) {
                        setVerifyToken('');
                        setVerifyEdited(true);
                      }
                    }}
                    disabled={!canEditSettings}
                    className="border-border bg-muted text-foreground placeholder:text-muted-foreground"
                  />

                  <p className="text-xs text-muted-foreground">
                    {config?.verify_token && !verifyEdited
                      ? t('webhookVerifyTokenSaved')
                      : t('webhookVerifyTokenHint')}
                  </p>
                </div>

                <div className="space-y-2">
                  <Label className="text-muted-foreground">
                    {t('twoStepPin')}
                    <span className="ml-1 text-muted-foreground">
                      {t('optional')}
                    </span>
                  </Label>

                  <Input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder={t('pinPlaceholder')}
                    value={pin}
                    onChange={(e) =>
                      setPin(
                        e.target.value.replace(/\D/g, '').slice(0, 6)
                      )
                    }
                    disabled={!canEditSettings}
                    className="tracking-widest border-border bg-muted text-foreground placeholder:text-muted-foreground"
                  />

                  <p className="text-xs leading-relaxed text-muted-foreground">
                    <span
                      dangerouslySetInnerHTML={{
                        __html: t('pinHint'),
                      }}
                    />
                  </p>
                </div>
              </CardContent>
            </Card>

            {/* Webhook URL */}
            <Card>
              <CardHeader>
                <CardTitle className="text-foreground">
                  {t('webhookTitle')}
                </CardTitle>
                <CardDescription className="text-muted-foreground">
                  {t('webhookDesc')}
                </CardDescription>
              </CardHeader>

              <CardContent>
                <div className="space-y-2">
                  <Label className="text-muted-foreground">
                    {t('webhookUrl')}
                  </Label>

                  <div className="flex gap-2">
                    <Input
                      readOnly
                      value={webhookUrl}
                      className="border-border bg-muted font-mono text-sm text-muted-foreground"
                    />

                    <Button
                      variant="outline"
                      size="icon"
                      onClick={handleCopyWebhookUrl}
                      className="shrink-0 border-border text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Copy className="size-4" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Inbound media retention */}
            {config && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-foreground">
                    {t('mediaTitle')}
                  </CardTitle>
                  <CardDescription className="text-muted-foreground">
                    {t('mediaDesc')}
                  </CardDescription>
                </CardHeader>

                <CardContent>
                  <div className="flex items-center justify-between gap-4 rounded-md border border-border p-3">
                    <div>
                      <p className="text-sm font-medium text-foreground">
                        {t('mirrorInbound')}
                      </p>

                      <p className="text-xs text-muted-foreground">
                        {t('mirrorInboundDesc')}
                      </p>

                      {!mirrorMedia && (
                        <p className="mt-1 text-xs text-amber-600 dark:text-amber-500">
                          {t('mirrorInboundOffWarning')}
                        </p>
                      )}
                    </div>

                    <Switch
                      checked={mirrorMedia}
                      onCheckedChange={handleToggleMirrorMedia}
                      disabled={
                        savingMirror || !canEditSettings
                      }
                      aria-label={t('mirrorInbound')}
                    />
                  </div>
                </CardContent>
              </Card>
            )}

            {/* API action buttons */}
            <div className="flex flex-wrap gap-3">
              <Button
                onClick={handleSave}
                disabled={saving || !canEditSettings}
                className="bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {saving ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {t('saving')}
                  </>
                ) : (
                  t('saveConfig')
                )}
              </Button>

              <Button
                variant="outline"
                onClick={handleTestConnection}
                disabled={
                  testing || !config || !canEditSettings
                }
                className="border-border text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {testing ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {t('testing')}
                  </>
                ) : (
                  <>
                    <Zap className="size-4" />
                    {t('testConnection')}
                  </>
                )}
              </Button>

              {config && (
                <Button
                  variant="outline"
                  onClick={handleReset}
                  disabled={resetting || !canEditSettings}
                  className="border-red-900 text-red-400 hover:bg-red-950/40 hover:text-red-300"
                >
                  {resetting ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      {t('resetting')}
                    </>
                  ) : (
                    <>
                      <RotateCcw className="size-4" />
                      {t('resetConfig')}
                    </>
                  )}
                </Button>
              )}
            </div>
          </div>

          {/* Setup instructions sidebar */}
          <div>
            <Card>
              <CardHeader>
                <CardTitle className="text-base text-foreground">
                  {t('setupInstructions')}
                </CardTitle>

                <CardDescription className="text-muted-foreground">
                  {t('setupInstructionsDesc')}
                </CardDescription>
              </CardHeader>

              <CardContent>
                <Accordion>
                  <AccordionItem className="border-border">
                    <AccordionTrigger className="text-muted-foreground hover:text-foreground hover:no-underline">
                      <span className="flex items-center gap-2">
                        <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                          1
                        </span>
                        {t('step1')}
                      </span>
                    </AccordionTrigger>

                    <AccordionContent className="text-muted-foreground">
                      <ol className="list-inside list-decimal space-y-1 text-sm">
                        <li
                          dangerouslySetInnerHTML={{
                            __html: t('step1_1'),
                          }}
                        />
                        <li>{t('step1_2')}</li>
                        <li>{t('step1_3')}</li>
                        <li>{t('step1_4')}</li>
                      </ol>
                    </AccordionContent>
                  </AccordionItem>

                  <AccordionItem className="border-border">
                    <AccordionTrigger className="text-muted-foreground hover:text-foreground hover:no-underline">
                      <span className="flex items-center gap-2">
                        <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                          2
                        </span>
                        {t('step2')}
                      </span>
                    </AccordionTrigger>

                    <AccordionContent className="text-muted-foreground">
                      <ol className="list-inside list-decimal space-y-1 text-sm">
                        <li>{t('step2_1')}</li>
                        <li>{t('step2_2')}</li>
                        <li>{t('step2_3')}</li>
                      </ol>
                    </AccordionContent>
                  </AccordionItem>

                  <AccordionItem className="border-border">
                    <AccordionTrigger className="text-muted-foreground hover:text-foreground hover:no-underline">
                      <span className="flex items-center gap-2">
                        <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                          3
                        </span>
                        {t('step3')}
                      </span>
                    </AccordionTrigger>

                    <AccordionContent className="text-muted-foreground">
                      <ol className="list-inside list-decimal space-y-1 text-sm">
                        <li>{t('step3_1')}</li>
                        <li
                          dangerouslySetInnerHTML={{
                            __html: t.raw('step3_2'),
                          }}
                        />
                        <li
                          dangerouslySetInnerHTML={{
                            __html: t.raw('step3_3'),
                          }}
                        />
                        <li
                          dangerouslySetInnerHTML={{
                            __html: t.raw('step3_4'),
                          }}
                        />
                      </ol>
                    </AccordionContent>
                  </AccordionItem>

                  <AccordionItem className="border-border">
                    <AccordionTrigger className="text-muted-foreground hover:text-foreground hover:no-underline">
                      <span className="flex items-center gap-2">
                        <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                          4
                        </span>
                        {t('step4')}
                      </span>
                    </AccordionTrigger>

                    <AccordionContent className="text-muted-foreground">
                      <ol className="list-inside list-decimal space-y-1 text-sm">
                        <li>{t('step4_1')}</li>
                        <li>{t('step4_2')}</li>
                        <li
                          dangerouslySetInnerHTML={{
                            __html: t.raw('step4_3'),
                          }}
                        />
                        <li
                          dangerouslySetInnerHTML={{
                            __html: t.raw('step4_4'),
                          }}
                        />
                        <li>{t('step4_5')}</li>
                      </ol>
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>

                <div className="mt-4 border-t border-border pt-4">
                  <a
                    href="https://developers.facebook.com/docs/whatsapp/cloud-api/get-started"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm text-primary transition-colors hover:text-primary/80"
                  >
                    <ExternalLink className="size-3.5" />
                    {t('metaDocs')}
                  </a>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </section>
  );
}

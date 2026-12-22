import { FC, useEffect, useMemo, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import CircularProgress from '@mui/material/CircularProgress';
import Autocomplete from '@mui/material/Autocomplete';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Alert from '@mui/material/Alert';
import Accordion from '@mui/material/Accordion';
import AccordionSummary from '@mui/material/AccordionSummary';
import AccordionDetails from '@mui/material/AccordionDetails';
import Tooltip from '@mui/material/Tooltip';
import InputAdornment from '@mui/material/InputAdornment';
import Chip from '@mui/material/Chip';
import { ContentCopy, Code, ExpandMore, Check } from '@mui/icons-material';
import { usePermission } from '@backstage/plugin-permission-react';
import {
  VirtualKey,
  ModelInfo,
  TeamInfo,
  GenerateKeyRequest,
  GenerateKeyResponse,
  UpdateKeyRequest,
  LiteLlmConfig,
} from '../types';
import { DEFAULT_KEY_DURATIONS, NEVER_KEY_DURATION, litellmKeyResetSpendPermission, formatDurationLabel } from '@acarmisc/backstage-plugin-litellm-common';
import { estimateTokensFromBudget } from '../format';
import { useCopyToClipboard } from '../hooks';
import { validateKeyForm, firstInvalidField, expiryPreview, priciestInputPrice } from '../keyFormValidation';

/**
 * Single form dialog for both key creation (`mode="create"`) and key editing
 * (`mode="edit"`).
 *
 * Create mode: alias (pre-filled), team, duration, budget (+unlimited when gated
 * on, defaulting to the team limit), models and TPM/RPM in the Advanced
 * accordion (models locked until a team is picked), and the post-generation
 * screen with copyable key + starter snippets.
 *
 * Edit mode: the same shared fields but no duration (expiry is immutable after
 * creation) and no team switch (LiteLLM /key/update semantics); adds a masked
 * key header and the Danger Zone (reset spend). Budget validation, the
 * unlimited toggle and the team-scoped model filtering behave exactly as they
 * do at creation time.
 */
import {
  createForm,
  editForm,
  changedEditFields,
  isModelAllowedByTeam,
  aliasHelperText,
  teamHelperText,
  budgetHelperText,
} from './keyFormHelpers';
import { buildSnippets, SnippetTabs, type Snippets } from './KeySnippets';

export type KeyFormDialogMode = 'create' | 'edit';

export interface KeyFormDialogProps {
  open: boolean;
  onClose: () => void;
  /** `create` generates a new key; `edit` updates an existing one. */
  mode: KeyFormDialogMode;
  /** Key being edited (edit mode only). */
  keyToEdit?: VirtualKey | null;
  keys: VirtualKey[];
  models: ModelInfo[];
  modelsError?: Error;
  onRetryModels?: () => void;
  teams: TeamInfo[];
  /** Current user's LiteLLM user id, used to pre-fill a default key alias. */
  username?: string;
  /** Controls for the key form; see litellm.keyGeneration and litellm.keys.allowedDurations in app-config.yaml. */
  keyGenerationSettings?: { allowUnlimitedBudget: boolean; teamRequired: boolean; allowedDurations?: string[]; fixedTeam?: string; personalOnly?: boolean };
  onCreateKey: (request: GenerateKeyRequest) => Promise<GenerateKeyResponse>;
  onUpdateKey: (keyId: string, request: UpdateKeyRequest) => Promise<void>;
  onResetKeySpend?: (keyId: string) => Promise<void>;
  onGetConfig: () => Promise<LiteLlmConfig>;
}

export const KeyFormDialog: FC<KeyFormDialogProps> = ({
  open,
  onClose,
  mode,
  keyToEdit = null,
  keys,
  models,
  modelsError,
  onRetryModels,
  teams,
  username,
  keyGenerationSettings,
  onCreateKey,
  onUpdateKey,
  onResetKeySpend,
  onGetConfig,
}) => {
  const isCreate = mode === 'create';
  const configuredDurations = keyGenerationSettings?.allowedDurations;
  const durationOptions = configuredDurations?.length ? configuredDurations : DEFAULT_KEY_DURATIONS;
  // "never" can be picked but is never preselected.
  const defaultDuration = durationOptions.includes('30d')
    ? '30d'
    : durationOptions.find(d => d !== NEVER_KEY_DURATION);
  const fixedTeam = isCreate ? keyGenerationSettings?.fixedTeam : undefined;
  const [generateForm, setGenerateForm] = useState<GenerateKeyRequest>(createForm(username, defaultDuration, fixedTeam));
  const [editFormState, setEditFormState] = useState<UpdateKeyRequest>({});
  const [unlimitedBudget, setUnlimitedBudget] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [newKeyValue, setNewKeyValue] = useState<string | null>(null);
  const [newKeySnippets, setNewKeySnippets] = useState<Snippets | null>(null);
  const [newKeyModel, setNewKeyModel] = useState<string>('');
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [resetSpendConfirm, setResetSpendConfirm] = useState(false);
  const [resetSpendSubmitting, setResetSpendSubmitting] = useState(false);
  const [config, setConfig] = useState<LiteLlmConfig | null>(null);
  const [secretCopied, setSecretCopied] = useState(false);
  const [closeWithoutCopyConfirm, setCloseWithoutCopyConfirm] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);

  // Refs for focusing first invalid field
  const teamInputRef = useRef<HTMLInputElement>(null);
  const aliasInputRef = useRef<HTMLInputElement>(null);
  const budgetInputRef = useRef<HTMLInputElement>(null);

  // Clipboard hook for all copy operations
  const clipboardSecret = useCopyToClipboard();
  const clipboardSnippet = useCopyToClipboard();
  const clipboardEndpoint = useCopyToClipboard();

  // Permission check for reset spend
  const resetSpendPermission = usePermission({ permission: litellmKeyResetSpendPermission });
  const canResetSpend = !resetSpendPermission.loading && resetSpendPermission.allowed;

  // Re-arm the form each time the dialog opens so a stale result from a
  // previous run (or another user's session) is never shown.
  useEffect(() => {
    if (open) {
      if (isCreate) {
        setGenerateForm(createForm(username, defaultDuration, fixedTeam));
      } else if (keyToEdit) {
        setEditFormState(editForm(keyToEdit));
        setUnlimitedBudget(
          keyGenerationSettings?.allowUnlimitedBudget === true &&
            (keyToEdit.max_budget === null || keyToEdit.max_budget === undefined),
        );
      } else {
        setEditFormState({});
        setUnlimitedBudget(false);
      }
      setNewKeyValue(null);
      setNewKeySnippets(null);
      setNewKeyModel('');
      setGenerateError(null);
      setEditError(null);
      setResetSpendConfirm(false);
      setSecretCopied(false);
      setCloseWithoutCopyConfirm(false);
      setTouched({});
      setSubmitAttempted(false);
    }
  }, [open, isCreate, keyToEdit, username, keyGenerationSettings?.allowUnlimitedBudget, defaultDuration, fixedTeam]);

  // Fetch config to check key action capabilities. Kept separate from the
  // reset effect above and reading `onGetConfig` through a ref: parents often
  // pass an inline callback, and depending on its identity would re-run the
  // reset on every parent render, wiping a freshly generated key (or the
  // user's in-progress input).
  const onGetConfigRef = useRef(onGetConfig);
  onGetConfigRef.current = onGetConfig;
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    onGetConfigRef.current()
      .then(c => { if (!cancelled) setConfig(c); })
      .catch(() => { if (!cancelled) setConfig(null); });
    return () => { cancelled = true; };
  }, [open]);

  const allowUnlimitedBudget = keyGenerationSettings?.allowUnlimitedBudget ?? false;
  // Personal-only keys: in create mode there is no team to pick, require or send.
  const personalOnly = isCreate && keyGenerationSettings?.personalOnly === true;
  const teamRequired = !personalOnly && (keyGenerationSettings?.teamRequired ?? true);

  const formData = isCreate ? generateForm : editFormState;
  const setFormData = (patch: Partial<GenerateKeyRequest> & Partial<UpdateKeyRequest>) => {
    if (isCreate) {
      setGenerateForm(prev => ({ ...prev, ...patch }));
    } else {
      setEditFormState(prev => ({ ...prev, ...patch }));
    }
  };

  // Create mode names the field `alias`; edit mode `key_alias` (matching the
  // LiteLLM payload shapes). One accessor keeps the shared JSX mode-agnostic.
  const currentAlias = (isCreate ? generateForm.alias : editFormState.key_alias) ?? '';
  const setAliasField = (value: string) => {
    if (isCreate) setFormData({ alias: value });
    else setFormData({ key_alias: value });
  };

  const selectedTeam = teams.find(t => t.team_id === (isCreate ? generateForm.team_id : undefined)) ?? null;
  const notInFixedTeam = !!fixedTeam && !teams.some(t => t.team_id === fixedTeam);

  // In edit mode, filter models by the key's team_id (fixed after creation).
  // In create mode, filter by the currently selected team.
  const teamIdForModels = isCreate ? generateForm.team_id : keyToEdit?.team_id;
  const teamForModels = teams.find(t => t.team_id === teamIdForModels) ?? null;

  // Once a team is selected, only offer models that team is actually allowed
  // to use — `models` here is already scoped to what the user can access.
  // Applies on edit too, so a key can no longer drift out of its team's
  // allowlist via /key/update.
  const availableModels = useMemo(() => {
    return models.filter(m => isModelAllowedByTeam(m, teamForModels?.models));
  }, [models, teamForModels]);

  const selectedModels = availableModels.filter(m => (formData.models || []).includes(m.model_name));
  // Create mode: models can't be picked until a team is chosen (when teams exist).
  const modelsLocked = isCreate && teams.length > 0 && !selectedTeam;
  let modelsHelperText = 'Leave empty to allow all models';
  if (modelsLocked) modelsHelperText = 'Select a team first';
  else if (teamForModels) modelsHelperText = 'Leave empty to allow all models available to this team';

  // ── Validation using the validation module ────────────────────────────────
  const validationErrors = validateKeyForm(formData, {
    teamRequired,
    unlimitedBudget,
    isCreate,
    notInFixedTeam,
  });

  // Show errors only if the field was touched or submit was attempted
  const showError = (field: string) => touched[field] || submitAttempted;
  const aliasError = showError('alias') && !!validationErrors.alias;
  const teamError = showError('team') && !!validationErrors.team;
  const budgetInvalid = showError('budget') && !!validationErrors.budget;

  // Issue #35: warn (don't block) when the alias already matches one of the
  // user's loaded keys — LiteLLM enforces globally-unique aliases.
  const aliasDuplicate = !!currentAlias && keys.some(k => k.key_alias === currentAlias && k !== keyToEdit);

  // ── Budget estimate at the priciest selected model's input rate ──────────
  const budgetEstimate = useMemo(() => {
    if (unlimitedBudget || budgetInvalid) return null;
    const pricePerToken = priciestInputPrice(selectedModels);
    if (pricePerToken === null) return null;
    return estimateTokensFromBudget(formData.max_budget ?? 0, pricePerToken);
  }, [formData.max_budget, selectedModels, unlimitedBudget, budgetInvalid]);

  const handleGenerate = async () => {
    // Validate before submitting
    const errors = validateKeyForm(generateForm, {
      teamRequired,
      unlimitedBudget,
      isCreate: true,
      notInFixedTeam,
    });

    if (Object.keys(errors).length > 0) {
      setSubmitAttempted(true);
      // Focus first invalid field
      const firstInvalid = firstInvalidField(errors, true);
      if (firstInvalid === 'team' && teamInputRef.current) {
        teamInputRef.current.focus();
      } else if (firstInvalid === 'alias' && aliasInputRef.current) {
        aliasInputRef.current.focus();
      } else if (firstInvalid === 'budget' && budgetInputRef.current) {
        budgetInputRef.current.focus();
      }
      return;
    }

    setSubmitting(true);
    setGenerateError(null);
    try {
      const request: GenerateKeyRequest = {
        ...(generateForm as GenerateKeyRequest),
        max_budget: unlimitedBudget ? null : generateForm.max_budget,
      };
      if (personalOnly) delete request.team_id;
      const response = await onCreateKey(request);
      // When the key allows all models (none explicitly picked), fall back to
      // the first model actually allowed for the chosen team so snippets show
      // a working example rather than an empty model name.
      const model = generateForm.models?.[0] ?? availableModels[0]?.model_name ?? '';
      setNewKeyValue(response.key);
      setNewKeyModel(model);
      setNewKeySnippets(null);
      try {
        const fetchedConfig = await onGetConfig();
        if (fetchedConfig.baseUrl) {
          setNewKeySnippets(
            buildSnippets(fetchedConfig.baseUrl, response.key, model, fetchedConfig.display?.keySnippets),
          );
        }
      } catch {
        // Snippets are a nice-to-have; the raw key is still shown.
      }
      setGenerateForm(createForm(username, defaultDuration, fixedTeam));
      setUnlimitedBudget(false);
    } catch (error: any) {
      setGenerateError(error?.message ?? 'Failed to generate key');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdate = async () => {
    if (!keyToEdit) return;

    // Validate before submitting
    const errors = validateKeyForm(editFormState, {
      teamRequired,
      unlimitedBudget,
      isCreate: false,
    });

    if (Object.keys(errors).length > 0) {
      setSubmitAttempted(true);
      // Focus first invalid field
      const firstInvalid = firstInvalidField(errors, false);
      if (firstInvalid === 'alias' && aliasInputRef.current) {
        aliasInputRef.current.focus();
      } else if (firstInvalid === 'budget' && budgetInputRef.current) {
        budgetInputRef.current.focus();
      }
      return;
    }

    setSubmitting(true);
    setEditError(null);
    try {
      const request = changedEditFields(editForm(keyToEdit), editFormState, unlimitedBudget);
      if (Object.keys(request).length > 0) {
        await onUpdateKey(keyToEdit.token ?? keyToEdit.key, request);
      }
      onClose();
    } catch (error: any) {
      setEditError(error?.message ?? 'Failed to update key');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSpend = async () => {
    if (!keyToEdit || !onResetKeySpend) return;
    setResetSpendSubmitting(true);
    try {
      await onResetKeySpend(keyToEdit.token ?? keyToEdit.key);
      setResetSpendConfirm(false);
      onClose();
    } catch (e: any) {
      // Keep the dialog open and say what went wrong instead of closing as if it worked.
      setResetSpendConfirm(false);
      setEditError(e?.message ?? 'Failed to reset spend');
    } finally {
      setResetSpendSubmitting(false);
    }
  };

  const handleCloseWithoutConfirm = () => {
    onClose();
    setGenerateError(null);
    setEditError(null);
    setNewKeyValue(null);
    setNewKeySnippets(null);
    setGenerateForm(createForm(username, defaultDuration, fixedTeam));
    setEditFormState({});
    setUnlimitedBudget(false);
    setResetSpendConfirm(false);
    setSecretCopied(false);
    setCloseWithoutCopyConfirm(false);
  };

  // Handle close when showing the secret — check if copied first
  const handleCloseSecretDialog = () => {
    if (newKeyValue && !secretCopied) {
      // Show confirmation before closing
      setCloseWithoutCopyConfirm(true);
    } else {
      handleCloseWithoutConfirm();
    }
  };

  const handleConfirmCloseWithoutCopy = () => {
    setCloseWithoutCopyConfirm(false);
    handleCloseWithoutConfirm();
  };

  // Handle Dialog close events (Escape, backdrop click)
  const handleDialogClose = (_event: unknown, reason: string) => {
    // If showing a secret, ignore backdrop and escape
    if (newKeyValue && (reason === 'backdropClick' || reason === 'escapeKeyDown')) {
      return;
    }
    handleCloseSecretDialog();
  };

  const modelOption = (m: ModelInfo) => {
    const inCost = fmtCost(m.input_cost_per_token);
    const outCost = fmtCost(m.output_cost_per_token);
    const ctx = formatContextWindow(m.max_input_tokens, m.max_output_tokens);
    return (
      <Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
          <span>{m.model_name}</span>
          {m.supports_function_calling && <Chip size="small" variant="outlined" label="Tools" />}
          {m.supports_vision && <Chip size="small" variant="outlined" label="Vision" />}
        </Box>
        {ctx && (
          <Typography variant="caption" color="text.secondary" sx={{ ml: 1 }}>
            {ctx}
          </Typography>
        )}
        {(inCost || outCost) && (
          <Typography variant="caption" color="text.secondary" sx={{ ml: 1 }}>
            {inCost} in · {outCost} out
          </Typography>
        )}
      </Box>
    );
  };

  const renderTeamField = () => {
    if (personalOnly) return null;
    if (notInFixedTeam) {
      return (
        <Typography variant="body2" color="error">
          Keys must belong to team {fixedTeam}, and you are not in that team yet. Contact your administrator.
        </Typography>
      );
    }
    if (teams.length > 0) {
      return (
        <Autocomplete
          options={teams}
          getOptionLabel={t => t.team_alias || t.team_id}
          value={selectedTeam}
          onChange={(_e, team) => {
            const restrictedModels = (formData.models || []).filter(name => {
              const model = models.find(m => m.model_name === name);
              return model ? isModelAllowedByTeam(model, team?.models) : false;
            });
            // Budget defaults to the team's limit; a team without one keeps the current value.
            setFormData({
              team_id: team?.team_id,
              models: team ? restrictedModels : [],
              ...(team?.max_budget ? { max_budget: team.max_budget } : {}),
            });
          }}
          disabled={!isCreate || !!fixedTeam}
          onBlur={() => setTouched(prev => ({ ...prev, team: true }))}
          renderInput={params => (
            <TextField
              {...params}
              inputRef={teamInputRef}
              label="Team"
              error={teamError}
              helperText={
                isCreate
                  ? teamHelperText(teamError, teamRequired, !!fixedTeam)
                  : 'Team binding is fixed after creation — delete and recreate the key to change it'
              }
              required={isCreate && teamRequired}
              fullWidth
            />
          )}
        />
      );
    }
    if (teamRequired && isCreate) {
      return (
        <Typography variant="body2" color="error">
          Team selection is required, but you don't belong to any team yet — contact your administrator.
        </Typography>
      );
    }
    return null;
  };

  const editKeyId = keyToEdit?.token ?? keyToEdit?.key ?? '';

  const renderDangerZone = () => {
    if (isCreate || !onResetKeySpend) return null;
    // Hide the danger zone if allowOwnerResetSpend is false or permission not granted
    if (!config?.keyActions?.allowOwnerResetSpend || !canResetSpend) return null;
    return (
      <Box mt={1} pt={2} borderTop="1px solid" sx={{ borderColor: 'divider' }}>
        <Typography variant="caption" color="text.secondary" display="block" mb={1}>
          Danger Zone
        </Typography>
        {!resetSpendConfirm ? (
          <Button
            size="small"
            color="warning"
            variant="outlined"
            onClick={() => setResetSpendConfirm(true)}
          >
            Reset Spend to $0
          </Button>
        ) : (
          <Box display="flex" alignItems="center" gap={1} flexWrap="wrap">
            <Typography variant="body2" color="warning.main">
              Zero out spend counter?
            </Typography>
            <Button
              size="small"
              color="warning"
              variant="contained"
              disabled={resetSpendSubmitting}
              onClick={handleResetSpend}
            >
              {resetSpendSubmitting ? <CircularProgress size={16} /> : 'Confirm'}
            </Button>
            <Button size="small" onClick={() => setResetSpendConfirm(false)}>
              Cancel
            </Button>
          </Box>
        )}
      </Box>
    );
  };

  const maskKey = (key: string): string => {
    if (key.length <= 8) return '***';
    return `${key.slice(0, 4)}...${key.slice(-4)}`;
  };

  let dialogTitle = 'Edit Key';
  if (newKeyValue) dialogTitle = 'Key Generated';
  else if (isCreate) dialogTitle = 'Generate New Key';

  const submitLabel = isCreate ? 'Generate' : 'Save';
  return (
    <Dialog
      open={open}
      onClose={handleDialogClose}
      disableEscapeKeyDown={!!newKeyValue}
      maxWidth="sm"
      fullWidth
    >
      <DialogTitle>{dialogTitle}</DialogTitle>
      <DialogContent>
        {newKeyValue ? (
          <Box>
            <Alert severity="warning" sx={{ mb: 2 }}>
              Copy this key now. It will never be shown again.
            </Alert>
            <Box
              display="flex"
              alignItems="center"
              gap={1}
              mt={2}
              p={2}
              sx={{
                backgroundColor: 'action.hover',
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: 1,
              }}
            >
              <Typography
                component="code"
                color="text.primary"
                sx={{ fontFamily: 'monospace', wordBreak: 'break-all', flex: 1 }}
              >
                {newKeyValue}
              </Typography>
              <Tooltip title={clipboardSecret.copied ? 'Copied' : 'Copy API key'} placement="top">
                <IconButton
                  aria-label="Copy API key"
                  onClick={async () => {
                    const success = await clipboardSecret.copy(newKeyValue);
                    if (success) {
                      setSecretCopied(true);
                    }
                  }}
                >
                  {clipboardSecret.copied ? <Check /> : <ContentCopy />}
                </IconButton>
              </Tooltip>
            </Box>

            {newKeyValue && !newKeySnippets && (
              <Box mt={2}>
                <Typography variant="caption" color="text.secondary" display="block" gutterBottom>
                  Public endpoint
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Endpoint not configured
                </Typography>
              </Box>
            )}

            {newKeySnippets && (
              <Box mt={2}>
                <Typography variant="caption" color="text.secondary" display="block" gutterBottom>
                  Public endpoint — paste into any tool's base URL / API base field
                </Typography>
                <Box
                  display="flex"
                  alignItems="center"
                  gap={1}
                  p={1.5}
                  sx={{
                    backgroundColor: 'action.hover',
                    border: '1px solid',
                    borderColor: 'divider',
                    borderRadius: 1,
                  }}
                >
                  <Typography
                    component="code"
                    color="text.primary"
                    sx={{ fontFamily: 'monospace', fontSize: 13, wordBreak: 'break-all', flex: 1 }}
                  >
                    {newKeySnippets.publicEndpoint}
                  </Typography>
                  <Tooltip title={clipboardEndpoint.copied ? 'Copied' : 'Copy endpoint'} placement="top">
                    <IconButton
                      size="small"
                      aria-label="Copy endpoint"
                      onClick={() => clipboardEndpoint.copy(newKeySnippets.publicEndpoint)}
                    >
                      {clipboardEndpoint.copied ? <Check fontSize="small" /> : <ContentCopy fontSize="small" />}
                    </IconButton>
                  </Tooltip>
                </Box>
              </Box>
            )}

            {newKeySnippets && (
              <Box mt={3}>
                <Box display="flex" alignItems="center" gap={1} mb={1}>
                  <Code fontSize="small" color="action" />
                  <Typography variant="subtitle2">
                    Start calling the proxy — paste and run
                  </Typography>
                </Box>
                <SnippetTabs snippets={newKeySnippets} model={newKeyModel} copyState={clipboardSnippet} />
              </Box>
            )}
          </Box>
        ) : (
          <Box display="flex" flexDirection="column" gap={2} mt={1}>
            {!isCreate && (
              <Typography variant="body2" color="text.secondary">
                <code style={{ fontFamily: 'monospace', color: 'inherit' }}>{maskKey(editKeyId)}</code>
              </Typography>
            )}
            {generateError && (
              <Alert severity="error" onClose={() => setGenerateError(null)}>
                {generateError}
              </Alert>
            )}
            {editError && (
              <Alert severity="error" onClose={() => setEditError(null)}>
                {editError}
              </Alert>
            )}

            {/* Field order: Team → Budget → Duration → Alias → Advanced (Models, TPM, RPM) */}
            {renderTeamField()}

            {allowUnlimitedBudget && (
              <FormControlLabel
                control={
                  <Checkbox
                    checked={unlimitedBudget}
                    onChange={(e) => {
                      setUnlimitedBudget(e.target.checked);
                      if (e.target.checked) {
                        setFormData({ max_budget: null });
                      } else {
                        setFormData({ max_budget: editFormState.max_budget ?? generateForm.max_budget ?? 100 });
                      }
                    }}
                  />
                }
                label="Unlimited budget"
              />
            )}
            <TextField
              inputRef={budgetInputRef}
              label="Max Budget"
              type="number"
              value={unlimitedBudget ? '' : formData.max_budget ?? ''}
              onChange={(e) => {
                setFormData({ max_budget: e.target.value ? Number(e.target.value) : undefined });
                setGenerateError(null);
                setEditError(null);
              }}
              onBlur={() => setTouched(prev => ({ ...prev, budget: true }))}
              error={budgetInvalid}
              helperText={budgetHelperText(budgetInvalid, budgetEstimate, unlimitedBudget)}
              disabled={unlimitedBudget}
              required
              fullWidth
              InputProps={{
                startAdornment: <InputAdornment position="start">$</InputAdornment>,
              }}
              inputProps={{ min: 0, step: 0.01 }}
            />

            {!isCreate ? null : (
              <>
                <TextField
                  select
                  label="Duration"
                  value={generateForm.duration ?? ''}
                  onChange={(e) => setFormData({ duration: e.target.value })}
                  fullWidth
                >
                  {durationOptions.map((duration) => (
                    <MenuItem key={duration} value={duration}>
                      {formatDurationLabel(duration)}
                    </MenuItem>
                  ))}
                </TextField>
                {generateForm.duration && (
                  <Typography variant="caption" color="text.secondary">
                    {expiryPreview(generateForm.duration)}
                  </Typography>
                )}
              </>
            )}

            <TextField
              inputRef={aliasInputRef}
              label="Alias"
              value={currentAlias}
              onChange={(e) => {
                setAliasField(e.target.value);
                setGenerateError(null);
                setEditError(null);
              }}
              onBlur={() => setTouched(prev => ({ ...prev, alias: true }))}
              error={aliasError}
              color={aliasDuplicate ? 'warning' : undefined}
              helperText={aliasHelperText(aliasError, aliasDuplicate)}
              required
              fullWidth
            />

            <Accordion disableGutters elevation={0} sx={{ border: '1px solid', borderColor: 'divider', '&:before': { display: 'none' } }}>
              <AccordionSummary expandIcon={<ExpandMore />}>
                <Typography variant="body2" fontWeight={600}>Advanced</Typography>
              </AccordionSummary>
              <AccordionDetails sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {(availableModels.length > 0 || modelsError) && (
                  <>
                    {modelsError ? (
                      <TextField
                        label="Models"
                        disabled
                        value=""
                        helperText="Couldn't load models. Retry"
                        fullWidth
                      />
                    ) : (
                      <Autocomplete
                        multiple
                        disabled={modelsLocked}
                        options={availableModels}
                        groupBy={m => m.mode || 'other'}
                        getOptionLabel={m => m.model_name}
                        value={selectedModels}
                        onChange={(_e, selected) =>
                          setFormData({ models: selected.map(m => m.model_name) })
                        }
                        renderOption={(props, m) => <li {...props}>{modelOption(m)}</li>}
                        renderInput={params => (
                          <TextField
                            {...params}
                            label="Models"
                            helperText={modelsHelperText}
                            fullWidth
                          />
                        )}
                      />
                    )}
                    {modelsError && onRetryModels && (
                      <Button size="small" onClick={onRetryModels}>
                        Retry
                      </Button>
                    )}
                  </>
                )}
                <TextField
                  label="TPM Limit"
                  type="number"
                  value={formData.tpm_limit ?? ''}
                  onChange={(e) =>
                    setFormData({ tpm_limit: e.target.value ? Number(e.target.value) : undefined })
                  }
                  helperText="Max tokens per minute this key can consume across all models. Leave blank for no limit."
                  fullWidth
                />
                <TextField
                  label="RPM Limit"
                  type="number"
                  value={formData.rpm_limit ?? ''}
                  onChange={(e) =>
                    setFormData({ rpm_limit: e.target.value ? Number(e.target.value) : undefined })
                  }
                  helperText="Max requests per minute this key can make across all models. Leave blank for no limit."
                  fullWidth
                />
              </AccordionDetails>
            </Accordion>
            {renderDangerZone()}
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        {newKeyValue ? (
          <Button onClick={handleCloseSecretDialog} variant="contained" color="success">
            Done
          </Button>
        ) : (
          <>
            <Button onClick={handleCloseWithoutConfirm}>Cancel</Button>
            <Button
              onClick={isCreate ? handleGenerate : handleUpdate}
              variant="contained"
              color="primary"
              disabled={submitting}
            >
              {submitting ? <CircularProgress size={24} /> : submitLabel}
            </Button>
          </>
        )}
      </DialogActions>

      {/* Confirm close without copying the secret */}
      <Dialog open={closeWithoutCopyConfirm} onClose={() => setCloseWithoutCopyConfirm(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Close Without Copying?</DialogTitle>
        <DialogContent>
          <Typography>
            You haven't copied the key. Close anyway?
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCloseWithoutCopyConfirm(false)}>
            Go back
          </Button>
          <Button
            onClick={handleConfirmCloseWithoutCopy}
            variant="contained"
            color="error"
          >
            Close anyway
          </Button>
        </DialogActions>
      </Dialog>
    </Dialog>
  );
};

function fmtCost(perToken?: number): string | null {
  if (!perToken) return null;
  const per1k = perToken * 1000;
  return per1k < 0.01 ? `$${(perToken * 1_000_000).toFixed(2)}/M` : `$${per1k.toFixed(3)}/1K`;
}

function formatContextWindow(
  maxInput?: number,
  maxOutput?: number,
): string | null {
  if (!maxInput && !maxOutput) return null;
  const fmt = (n?: number) => {
    if (!n) return null;
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${Math.round(n / 1000)}K`;
    return String(n);
  };
  const inPart = fmt(maxInput);
  const outPart = fmt(maxOutput);
  if (inPart && outPart) return `ctx ${inPart} in / ${outPart} out`;
  if (inPart) return `ctx ${inPart}`;
  if (outPart) return `ctx ${outPart} out`;
  return null;
}
import { useEffect, type FormEvent } from 'react';

export interface ServerSettingsModalProps {
  readonly open: boolean;
  readonly playerName: string;
  readonly clientId: string;
  readonly apiBaseUrl: string;
  readonly mpServerUrl: string;
  readonly token: string;
  readonly onPlayerNameChange: (next: string) => void;
  readonly onApiBaseUrlChange: (next: string) => void;
  readonly onMpServerUrlChange: (next: string) => void;
  readonly onTokenChange: (next: string) => void;
  readonly onClearSession: () => void;
  readonly onClose: () => void;
}

export function ServerSettingsModal({
  open,
  playerName,
  clientId,
  apiBaseUrl,
  mpServerUrl,
  token,
  onPlayerNameChange,
  onApiBaseUrlChange,
  onMpServerUrlChange,
  onTokenChange,
  onClearSession,
  onClose,
}: ServerSettingsModalProps) {
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onPlayerNameChange(playerName.trim());
    onApiBaseUrlChange(apiBaseUrl.trim());
    onMpServerUrlChange(mpServerUrl.trim());
    onTokenChange(token.trim());
    onClose();
  };

  return (
    <div
      className="settings-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="settings-modal"
        data-testid="server-settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="server-settings-title"
      >
        <div className="panel-header">
          <div>
            <h2 id="server-settings-title">Player &amp; Server Settings</h2>
            <p className="muted-copy">
              Configure your display name, server endpoints, or manual JWT access token.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-label="Close settings"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <form className="form-stack" onSubmit={handleSubmit}>
          <label className="field">
            <span className="field-label">Player Nickname</span>
            <input
              type="text"
              className="text-input"
              data-testid="settings-player-name-input"
              value={playerName}
              onChange={(e) => onPlayerNameChange(e.target.value)}
              placeholder="e.g. Alex_42"
              maxLength={32}
              autoComplete="nickname"
            />
            <span className="field-hint">
              3–32 characters: letters, numbers, underscores, or hyphens.
            </span>
          </label>

          <label className="field">
            <span className="field-label">API Server URL</span>
            <input
              type="url"
              className="text-input mono"
              data-testid="settings-api-url-input"
              value={apiBaseUrl}
              onChange={(e) => onApiBaseUrlChange(e.target.value)}
              placeholder="http://127.0.0.1:3001"
            />
          </label>

          <label className="field">
            <span className="field-label">Multiplayer Server URL (WS)</span>
            <input
              type="url"
              className="text-input mono"
              data-testid="mp-server-url-input"
              value={mpServerUrl}
              onChange={(e) => onMpServerUrlChange(e.target.value)}
              placeholder="ws://127.0.0.1:2567"
            />
          </label>

          <label className="field">
            <span className="field-label">Access Token (JWT)</span>
            <input
              type="password"
              className="text-input mono"
              data-testid="mp-token-input"
              value={token}
              onChange={(e) => onTokenChange(e.target.value)}
              placeholder="Optional manual Supabase or guest JWT"
            />
          </label>

          <div className="settings-meta-row">
            <span className="muted-copy">Device Client ID</span>
            <code className="mono settings-client-id" title={clientId}>
              {clientId.slice(0, 8)}…
            </code>
          </div>

          <div className="settings-modal-actions">
            <button
              type="button"
              className="btn btn-danger btn-sm"
              data-testid="settings-clear-session-btn"
              onClick={onClearSession}
            >
              Clear Session
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              data-testid="settings-save-btn"
            >
              Save &amp; Close
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

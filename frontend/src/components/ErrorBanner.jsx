// Shows a failed request. Pass `message` to show it; pass `onRetry` to offer a retry.
function ErrorBanner({ message, onRetry, onDismiss }) {
  if (!message) return null

  return (
    <div
      role="alert"
      style={{
        background: '#fdecea',
        color: '#7f1d1d',
        border: '1px solid #f5c2c0',
        borderRadius: '4px',
        padding: '10px 14px',
        margin: '0 0 16px',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        justifyContent: 'space-between',
      }}
    >
      <span>{message}</span>
      <span style={{ display: 'flex', gap: '8px' }}>
        {onRetry && <button type="button" onClick={onRetry}>Retry</button>}
        {onDismiss && <button type="button" onClick={onDismiss}>Dismiss</button>}
      </span>
    </div>
  )
}

export default ErrorBanner

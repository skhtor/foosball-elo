// Shows a failed request. Pass `message` to show it; pass `onRetry` to offer a retry.
function ErrorBanner({ message, onRetry, onDismiss }) {
  if (!message) return null

  return (
    <div role="alert" className="banner banner-error">
      <span>{message}</span>
      <span className="button-row">
        {onRetry && <button type="button" className="btn btn-secondary btn-small" onClick={onRetry}>Retry</button>}
        {onDismiss && <button type="button" className="btn btn-secondary btn-small" onClick={onDismiss}>Dismiss</button>}
      </span>
    </div>
  )
}

export default ErrorBanner

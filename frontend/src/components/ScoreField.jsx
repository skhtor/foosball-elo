// One score input. The label names the team, e.g. "Ann + Ben score".
// Used inside ScoreForm, and on its own in the Games page team blocks.
function ScoreField({ id, label, value, onChange, inputRef, describedBy, invalid = false }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        ref={inputRef}
        type="number"
        inputMode="numeric"
        min="0"
        step="1"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
      />
    </div>
  )
}

export default ScoreField

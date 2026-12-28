export function SaveBar({ changed, said, onUndo }: { changed: boolean; said: string; onUndo: () => void }) {
  return (
    <>
      <div className="uacts">
        <button type="submit" className="main">
          Save
        </button>
        {changed && (
          <button type="button" onClick={onUndo}>
            Undo changes
          </button>
        )}
      </div>
      <p role="status">{changed ? "Not saved yet." : said}</p>
    </>
  );
}

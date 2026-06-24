// the InventoRy wordmark - a pun on "Ryan". the trailing "Ry" gets the holo foil
// gradient (see .holo-text in globals.css). purely presentational and font-size
// agnostic, so it can drop into any header at the parent's size.
export default function Wordmark({ className }: { className?: string }) {
  return (
    <span className={className}>
      Invento<span className="holo-text">Ry</span>
    </span>
  );
}

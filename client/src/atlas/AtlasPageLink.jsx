import { pagePath } from "./routes";

export default function AtlasPageLink({
  page,
  navigate,
  context,
  viewParams,
  hash = "",
  onClick,
  ...attributes
}) {
  return (
    <a
      {...attributes}
      href={pagePath(page) + hash}
      onClick={(event) => {
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        onClick?.(event);
        if (event.defaultPrevented || !navigate) return;
        event.preventDefault();
        navigate(page, context, viewParams, hash);
      }}
    />
  );
}

import Link from "next/link";

type Tile = { id: string; version: string; caption: string; amount: string; day: string };

/** Entries with a photo as square tiles under month headings: 2 columns on a phone, 4 from md. Only thumbnails, loaded as they scroll into view. */
export function PhotoGrid({ groups }: { groups: { heading: string; tiles: Tile[] }[] }) {
  return (
    <div className="grid gap-5">
      {groups.map((group) => (
        <section key={group.heading}>
          <h2 className="mb-2 font-serif text-lg">{group.heading}</h2>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-2.5">
            {group.tiles.map((tile) => (
              <Link key={tile.id} href={`/activity/${tile.id}`} className="relative block aspect-square overflow-hidden rounded-2xl bg-secondary">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/photos/${tile.id}?size=thumb&v=${tile.version}`} alt="" loading="lazy" className="size-full object-cover" />
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2.5 pt-6 pb-2 text-xs leading-tight text-white">
                  <b className="block truncate text-[13px] font-semibold">{tile.caption}</b>
                  {tile.amount} · {tile.day}
                </span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

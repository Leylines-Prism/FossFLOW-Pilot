import React, { useEffect, useRef, useState } from 'react';
import { Icon as IconI } from 'src/types';
import { Grid, Box } from '@mui/material';
import { Icon } from './Icon';

interface Props {
  icons: IconI[];
  onMouseDown?: (icon: IconI) => void;
  onClick?: (icon: IconI) => void;
  onDoubleClick?: (icon: IconI) => void;
  hoveredIndex?: number;
  onHover?: (index: number) => void;
}

// Large packs (thousands of icons) are rendered in chunks as the user scrolls,
// so opening a group stays fast.
const CHUNK = 96;

export const IconGrid = ({ icons, onMouseDown, onClick, onDoubleClick, hoveredIndex, onHover }: Props) => {
  const [limit, setLimit] = useState(CHUNK);
  const sentinel = useRef<HTMLDivElement | null>(null);
  const visibleCount = Math.max(limit, (hoveredIndex ?? -1) + 1);
  const hasMore = icons.length > visibleCount;

  useEffect(() => {
    setLimit(CHUNK);
  }, [icons]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setLimit((l) => l + CHUNK);
        }
      },
      { rootMargin: '300px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, visibleCount]);

  return (
    <>
    <Grid container>
      {icons.slice(0, hasMore || typeof IntersectionObserver !== 'undefined' ? visibleCount : icons.length).map((icon, index) => {
        const isHovered = hoveredIndex === index;
        return (
          <Grid item xs={3} key={icon.id}>
            <Box
              sx={{
                backgroundColor: isHovered ? 'action.hover' : 'transparent',
                borderRadius: 1,
                transition: 'background-color 0.2s'
              }}
              onMouseEnter={() => onHover?.(index)}
            >
              <Icon
                icon={icon}
                onClick={() => {
                  onClick?.(icon);
                }}
                onMouseDown={() => {
                  onMouseDown?.(icon);
                }}
                onDoubleClick={() => {
                  onDoubleClick?.(icon);
                }}
              />
            </Box>
          </Grid>
        );
      })}
    </Grid>
    {hasMore && <div ref={sentinel} style={{ height: 1 }} />}
    </>
  );
};

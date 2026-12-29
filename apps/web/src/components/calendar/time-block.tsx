import * as React from "react";
import { format, differenceInMinutes } from "date-fns";
import { Check } from "lucide-react";
import type { TimeBlock as TimeBlockType } from "@open-sunsama/types";
import { cn } from "@/lib/utils";
import { calculateYFromTime, HOUR_HEIGHT } from "@/hooks/useCalendarDnd";
import { TimeBlockContextMenu } from "./time-block-context-menu";
import type { LayoutResult } from "./event-layout";
import { timePattern, timePatternNoPeriod } from "@/lib/time-format";

const COLUMN_GAP_PCT = 1; // gap between side-by-side overlapping items

interface TimeBlockProps {
  block: TimeBlockType;
  /**
   * Lane assignment from the side-by-side overlap layout. When N items
   * overlap at the same time slot, they split the column into N
   * sub-columns and each item renders in its assigned lane.
   */
  layout?: LayoutResult;
  onClick?: () => void;
  onEditBlock?: () => void;
  onDragStart?: (e: React.MouseEvent) => void;
  onResizeStart?: (e: React.MouseEvent, edge: "top" | "bottom") => void;
  onTouchStart?: (e: React.TouchEvent) => void;
  onTouchMove?: (e: React.TouchEvent) => void;
  onTouchEnd?: (e: React.TouchEvent) => void;
  onTouchCancel?: (e: React.TouchEvent) => void;
  onTouchResizeStart?: (e: React.TouchEvent, edge: "top" | "bottom") => void;
  onViewTask?: (taskId: string) => void;
  isSelected?: boolean;
  isDragging?: boolean;
  isTouchDragging?: boolean;
  justEndedDrag?: boolean;
  /** Disable right-click / long-press context menu (used on mobile where long-press drags). */
  disableContextMenu?: boolean;
  className?: string;
}

/**
 * Convert hex color to rgba string
 */
function hexToRgba(hex: string, alpha: number): string {
  // Remove # if present
  const cleanHex = hex.replace("#", "");

  // Parse hex values
  const r = parseInt(cleanHex.substring(0, 2), 16);
  const g = parseInt(cleanHex.substring(2, 4), 16);
  const b = parseInt(cleanHex.substring(4, 6), 16);

  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Whether a time block's linked task has been completed. Standalone blocks are never marked completed. */
export function isTimeBlockCompleted(
  block: Pick<TimeBlockType, "taskId" | "taskCompletedAt">
): boolean {
  return Boolean(block.taskId && block.taskCompletedAt);
}

/** Hover text for a block: its title, then when it runs. */
export function blockTooltip(
  title: string,
  start: Date,
  end: Date,
  isCompleted = false
): string {
  const heading = isCompleted ? `${title} (completed)` : title;
  return `${heading}\n${format(start, timePattern())} – ${format(end, timePattern())}`;
}

/**
 * Get color classes based on task status or custom color
 * Returns semi-transparent backgrounds for a clean Sunsama-like look
 */
function getBlockColors(block: TimeBlockType): {
  bg: string;
  border: string;
  text: string;
  textMuted: string;
} {
  // Default blue color
  const baseColor = block.color || "#3B82F6";

  return {
    bg: hexToRgba(baseColor, 0.15),
    border: hexToRgba(baseColor, 0.6),
    text: "inherit", // Use foreground color
    textMuted: "inherit", // Use muted-foreground via class
  };
}

/**
 * TimeBlock component for displaying scheduled time blocks on the timeline
 */
export function TimeBlock({
  block,
  layout = { lane: 0, columnCount: 1 },
  onClick,
  onEditBlock,
  onDragStart,
  onResizeStart,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
  onTouchResizeStart,
  onViewTask,
  isSelected = false,
  isDragging = false,
  isTouchDragging = false,
  justEndedDrag = false,
  disableContextMenu = false,
  className,
}: TimeBlockProps) {
  const startTime = new Date(block.startTime);
  const endTime = new Date(block.endTime);

  // Calculate position and size
  const top = calculateYFromTime(startTime);
  const durationMins = differenceInMinutes(endTime, startTime);
  const height = (durationMins / 60) * HOUR_HEIGHT;

  // Get colors
  const colors = getBlockColors(block);

  // Determine if block is too short to show full content
  const isCompact = height < 48;
  const isCompleted = isTimeBlockCompleted(block);

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (justEndedDrag) return;
    onClick?.();
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    // Don't start drag if clicking on resize handles
    if ((e.target as HTMLElement).closest?.("[data-resize]")) {
      return;
    }
    onDragStart?.(e);
  };

  const handleTopResize = (e: React.MouseEvent) => {
    e.stopPropagation();
    onResizeStart?.(e, "top");
  };

  const handleBottomResize = (e: React.MouseEvent) => {
    e.stopPropagation();
    onResizeStart?.(e, "bottom");
  };

  const blockNode = (
    <div
      data-time-block
      data-completed={isCompleted ? "true" : undefined}
      className={cn(
        "absolute z-10 my-0.5 rounded-md border-l-[3px] transition-all select-none",
        "hover:brightness-95 hover:z-20",
        isSelected && "ring-2 ring-primary ring-offset-1",
        isCompleted &&
          !isDragging &&
          !isTouchDragging &&
          "opacity-55 hover:opacity-75",
        isDragging && "opacity-50 cursor-grabbing",
        !isDragging && "cursor-grab",
        isTouchDragging && "opacity-60 scale-[1.02] shadow-lg z-20",
        className
      )}
      style={{
        top: `${top}px`,
        height: `${Math.max(height - 4, 20)}px`, // Account for margin
        // Side-by-side overlap: column split into layout.columnCount
        // lanes, item lives in lane N. 4px gutter on the leftmost
        // lane preserves the previous `left-1 right-1` look when no
        // overlap is happening.
        left: `calc(${(100 / layout.columnCount) * layout.lane}% + ${layout.lane === 0 ? "4px" : "1px"})`,
        width: `calc(${100 / layout.columnCount - COLUMN_GAP_PCT}% - ${layout.lane === 0 ? "4px" : "1px"})`,
        backgroundColor: colors.bg,
        borderColor: colors.border,
        ...(onTouchStart
          ? { WebkitTouchCallout: "none", WebkitUserSelect: "none" }
          : {}),
      }}
      onClick={handleClick}
      onMouseDown={handleMouseDown}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchCancel}
      onContextMenu={(e) => {
        if (disableContextMenu) e.preventDefault();
      }}
      role="button"
      tabIndex={0}
      aria-label={`${isCompleted ? "Completed time block" : "Time block"}: ${block.title} from ${format(startTime, timePattern())} to ${format(endTime, timePattern())}`}
      // Hover tooltip, so the time is readable on short blocks that hide it.
      title={blockTooltip(block.title, startTime, endTime, isCompleted)}
    >
      {/* Top resize handle - Larger touch target on mobile */}
      <div
        data-resize="top"
        title="Drag to change start time"
        className={cn(
          "absolute top-0 left-0 right-0 z-20 cursor-ns-resize hover:bg-black/10 rounded-t-sm",
          onTouchResizeStart
            ? "h-3.5 -mt-1.5 touch-none flex items-center justify-center"
            : "h-3 sm:h-2 -mt-1 sm:mt-0"
        )}
        onMouseDown={handleTopResize}
        onTouchStart={
          onTouchResizeStart
            ? (e) => {
                e.stopPropagation();
                onTouchResizeStart(e, "top");
              }
            : undefined
        }
      >
        {onTouchResizeStart && (
          <span className="h-0.5 w-6 rounded-full bg-foreground/25" />
        )}
      </div>

      {/* Content */}
      <div
        className={cn(
          "flex h-full flex-col overflow-hidden px-2",
          isCompact ? "py-0.5" : "py-1"
        )}
      >
        {/* Title - dark text for readability, check + strike-through when linked task is done */}
        <div className="flex min-w-0 items-center gap-1.5">
          {isCompleted && (
            <span
              aria-hidden="true"
              className={cn(
                "flex shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white",
                isCompact ? "h-3 w-3" : "h-3.5 w-3.5"
              )}
            >
              <Check
                className={isCompact ? "h-2 w-2" : "h-2.5 w-2.5"}
                strokeWidth={3}
              />
            </span>
          )}
          <p
            className={cn(
              "min-w-0 truncate font-medium text-foreground",
              isCompact ? "text-xs" : "text-sm",
              isCompleted && "line-through text-muted-foreground"
            )}
          >
            {block.title}
          </p>
        </div>

        {/* Time range - muted text, hide if too compact */}
        {!isCompact && (
          <p className="truncate text-xs text-muted-foreground">
            {format(startTime, timePatternNoPeriod())} -{" "}
            {format(endTime, timePattern())}
          </p>
        )}
      </div>

      {/* Bottom resize handle - Larger touch target on mobile */}
      <div
        data-resize="bottom"
        title="Drag to change end time"
        className={cn(
          "absolute bottom-0 left-0 right-0 z-20 cursor-ns-resize hover:bg-black/10 rounded-b-sm",
          onTouchResizeStart
            ? "h-3.5 -mb-1.5 touch-none flex items-center justify-center"
            : "h-3 sm:h-2 -mb-1 sm:mb-0"
        )}
        onMouseDown={handleBottomResize}
        onTouchStart={
          onTouchResizeStart
            ? (e) => {
                e.stopPropagation();
                onTouchResizeStart(e, "bottom");
              }
            : undefined
        }
      >
        {onTouchResizeStart && (
          <span className="h-0.5 w-6 rounded-full bg-foreground/25" />
        )}
      </div>
    </div>
  );

  if (disableContextMenu) {
    return blockNode;
  }

  return (
    <TimeBlockContextMenu
      timeBlock={block}
      onEdit={onClick}
      onEditBlock={onEditBlock}
      onViewTask={onViewTask}
    >
      {blockNode}
    </TimeBlockContextMenu>
  );
}

/**
 * TimeBlockPreview - Ghost preview shown while dragging
 */
interface TimeBlockPreviewProps {
  title: string;
  startTime: Date;
  endTime: Date;
  top: number;
  height: number;
  color?: string;
}

export function TimeBlockPreview({
  title,
  startTime,
  endTime,
  top,
  height,
  color,
}: TimeBlockPreviewProps) {
  const baseColor = color || "#3B82F6";
  const isCompact = height < 48;

  return (
    <div
      className="absolute left-1 right-1 z-30 my-0.5 rounded-md border-2 border-dashed pointer-events-none"
      style={{
        top: `${top}px`,
        height: `${Math.max(height - 4, 20)}px`,
        borderColor: hexToRgba(baseColor, 0.6),
        backgroundColor: hexToRgba(baseColor, 0.2),
      }}
    >
      {/* A short preview puts title and time on one line, so neither is clipped. */}
      <div
        className={cn(
          "flex h-full overflow-hidden px-2",
          isCompact ? "items-center gap-2 py-0.5" : "flex-col py-1"
        )}
      >
        <p
          className={cn(
            "truncate font-medium text-foreground",
            isCompact ? "text-xs" : "text-sm"
          )}
        >
          {title}
        </p>
        <p className="shrink-0 truncate text-xs text-muted-foreground">
          {format(startTime, timePatternNoPeriod())} -{" "}
          {format(endTime, timePattern())}
        </p>
      </div>
    </div>
  );
}

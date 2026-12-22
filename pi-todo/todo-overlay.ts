import type { ExtensionUIContext, Theme } from "@earendil-works/pi-coding-agent";
import {
  type TUI,
  type TuiMouseEvent,
  type TuiMouseEventResult,
  truncateToWidth,
} from "@earendil-works/pi-tui";
import { COLLAPSE_KEY_OFF, getMaxWidgetLines, resolveCollapseKey } from "./config.ts";
import { formatOverlayTaskLine, formatStatusLabel, t } from "./format.ts";
import { getRenderState } from "./state.ts";
import type { Task, TaskState } from "./types.ts";

const WIDGET_KEY = "rpiv-todos";

export interface OverlayLayout {
  visible: readonly Task[];
  hiddenCompleted: number;
  truncatedTail: number;
}

/**
 * Drop newest completed rows first to fit `budget` body rows, then truncate the
 * non-completed tail, reserving one row for the `+N more` summary on overflow.
 */
export function selectOverlayLayout(
  overlayTasks: readonly Task[],
  completedCount: number,
  budget: number,
): OverlayLayout {
  if (overlayTasks.length <= budget) {
    return { visible: overlayTasks, hiddenCompleted: 0, truncatedTail: 0 };
  }
  const innerBudget = Math.max(0, budget - 1);
  const nonCompletedCount = overlayTasks.length - completedCount;
  const visible: Task[] = [];

  if (nonCompletedCount <= innerBudget) {
    const maxCompleted = innerBudget - nonCompletedCount;
    let shownCompleted = 0;
    for (const task of overlayTasks) {
      if (task.status !== "completed") {
        visible.push(task);
      } else if (shownCompleted < maxCompleted) {
        visible.push(task);
        shownCompleted++;
      }
    }
    return { visible, hiddenCompleted: completedCount - shownCompleted, truncatedTail: 0 };
  }

  if (innerBudget > 0) {
    for (const task of overlayTasks) {
      if (task.status !== "completed") {
        visible.push(task);
        if (visible.length >= innerBudget) break;
      }
    }
  }
  return {
    visible,
    hiddenCompleted: completedCount,
    truncatedTail: nonCompletedCount - innerBudget,
  };
}

export class TodoOverlay {
  private uiCtx: ExtensionUIContext | undefined;
  private widgetRegistered = false;
  private tui: TUI | undefined;
  private completedTaskIdsPendingHide = new Set<number>();
  private hiddenCompletedTaskIds = new Set<number>();
  private lastNextId: number | undefined;
  private collapsed = false;

  setUICtx(ctx: ExtensionUIContext): void {
    if (ctx !== this.uiCtx) {
      this.uiCtx = ctx;
      this.widgetRegistered = false;
      this.tui = undefined;
    }
  }

  update(): void {
    if (!this.uiCtx) return;
    const state = getRenderState();
    this.syncTrackingForState(state);

    const hasVisible = state.tasks.some(
      (task) =>
        task.status !== "deleted" &&
        !(task.status === "completed" && this.hiddenCompletedTaskIds.has(task.id)),
    );
    if (!hasVisible) {
      if (this.widgetRegistered) {
        this.uiCtx.setWidget(WIDGET_KEY, undefined);
        this.widgetRegistered = false;
        this.tui = undefined;
      }
      return;
    }

    if (!this.widgetRegistered) {
      this.uiCtx.setWidget(
        WIDGET_KEY,
        (tui, factoryTheme) => {
          this.tui = tui;
          return {
            render: (width: number) => this.renderWidget(this.uiCtx?.theme ?? factoryTheme, width),
            handleMouse: (event) => this.handleHeadingClick(event),
            invalidate: () => {},
          };
        },
        { placement: "aboveEditor" },
      );
      this.widgetRegistered = true;
    } else {
      this.tui?.requestRender();
    }
  }

  resetCompletedDisplayState(): void {
    this.completedTaskIdsPendingHide.clear();
    this.hiddenCompletedTaskIds.clear();
    this.lastNextId = undefined;
  }

  hideCompletedTasksFromPreviousTurn(): void {
    if (this.completedTaskIdsPendingHide.size === 0) return;
    for (const id of this.completedTaskIdsPendingHide) this.hiddenCompletedTaskIds.add(id);
    this.completedTaskIdsPendingHide.clear();
    this.tui?.requestRender();
  }

  toggleCollapse(): void {
    this.collapsed = !this.collapsed;
    // Force full redraw when height switches between collapsed and expanded.
    this.tui?.requestRender(true);
  }

  isRegistered(): boolean {
    return this.widgetRegistered;
  }

  dispose(): void {
    if (this.uiCtx) this.uiCtx.setWidget(WIDGET_KEY, undefined);
    this.widgetRegistered = false;
    this.tui = undefined;
    this.uiCtx = undefined;
    this.collapsed = false;
    this.resetCompletedDisplayState();
  }

  /** Only a plain left click on the heading, so text selection, scrolling and
   * modified clicks keep working. Regular mode sends no mouse events. */
  private handleHeadingClick(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (event.type !== "click" || event.button !== "left" || event.y !== 0) return undefined;
    if (event.shift || event.alt || event.ctrl) return undefined;
    this.toggleCollapse();
    return { handled: true };
  }

  private beginStateSync(nextId: number): boolean {
    if (this.lastNextId !== undefined && nextId < this.lastNextId) {
      this.resetCompletedDisplayState();
    }
    this.lastNextId = nextId;
    return this.completedTaskIdsPendingHide.size > 0 || this.hiddenCompletedTaskIds.size > 0;
  }

  private pruneCompletedSets(activeCompletedIds: ReadonlySet<number>): void {
    for (const id of this.completedTaskIdsPendingHide) {
      if (!activeCompletedIds.has(id)) this.completedTaskIdsPendingHide.delete(id);
    }
    for (const id of this.hiddenCompletedTaskIds) {
      if (!activeCompletedIds.has(id)) this.hiddenCompletedTaskIds.delete(id);
    }
  }

  private syncTrackingForState(state: TaskState): void {
    if (!this.beginStateSync(state.nextId)) return;
    const activeCompletedIds = new Set<number>();
    for (const task of state.tasks) {
      if (task.status === "completed") activeCompletedIds.add(task.id);
    }
    this.pruneCompletedSets(activeCompletedIds);
  }

  private renderWidget(theme: Theme, width: number): string[] {
    const state = getRenderState();
    const activeCompletedIds = this.beginStateSync(state.nextId) ? new Set<number>() : undefined;
    const overlayTasks: Task[] = [];
    let completedCount = 0;
    let showIds = false;

    for (const task of state.tasks) {
      if (task.status === "deleted") continue;
      if (task.status === "completed") {
        activeCompletedIds?.add(task.id);
        if (this.hiddenCompletedTaskIds.has(task.id)) continue;
        completedCount++;
      }
      if (!showIds && task.blockedBy?.length) showIds = true;
      overlayTasks.push(task);
    }
    if (activeCompletedIds) this.pruneCompletedSets(activeCompletedIds);
    const maxWidgetLines = getMaxWidgetLines();
    // While off, no row counts as shown, so none is queued to hide next turn.
    if (overlayTasks.length === 0 || maxWidgetLines === 0) return [];

    const fit = (line: string): string => truncateToWidth(line, width, "…");
    const hasActive = completedCount < overlayTasks.length;
    const headingColor = hasActive ? "accent" : "dim";
    const headingText = `${t("overlay.heading", "Todos")} (${completedCount}/${overlayTasks.length})`;
    const heading = fit(
      `${theme.fg(headingColor, hasActive ? "●" : "○")} ${theme.fg(headingColor, headingText)}`,
    );

    if (this.collapsed) {
      const key = resolveCollapseKey();
      const hint =
        key === COLLAPSE_KEY_OFF
          ? t("overlay.collapsed", "collapsed")
          : t("overlay.expandHint", "{key} to expand").replace("{key}", key);
      return [heading, fit(`${theme.fg("dim", "└─")} ${theme.fg("dim", hint)}`), ""];
    }

    const bodyBudget =
      this.uiCtx?.getToolsExpanded?.() === true ? overlayTasks.length : maxWidgetLines - 1;
    const layout = selectOverlayLayout(overlayTasks, completedCount, bodyBudget);
    const hasOverflow = layout.hiddenCompleted > 0 || layout.truncatedTail > 0;
    const lines: string[] = [heading];

    for (let i = 0; i < layout.visible.length; i++) {
      const task = layout.visible[i];
      if (task.status === "completed") this.completedTaskIdsPendingHide.add(task.id);
      const branch = !hasOverflow && i === layout.visible.length - 1 ? "└─" : "├─";
      lines.push(fit(`${theme.fg("dim", branch)} ${formatOverlayTaskLine(task, theme, showIds)}`));
    }

    if (hasOverflow) {
      const parts: string[] = [];
      if (layout.hiddenCompleted > 0) {
        parts.push(`${layout.hiddenCompleted} ${formatStatusLabel("completed")}`);
      }
      if (layout.truncatedTail > 0) {
        parts.push(`${layout.truncatedTail} ${formatStatusLabel("pending")}`);
      }
      const totalHidden = layout.hiddenCompleted + layout.truncatedTail;
      const summary = `+${totalHidden} ${t("overlay.more", "more")} (${parts.join(", ")})`;
      lines.push(fit(`${theme.fg("dim", "└─")} ${theme.fg("dim", summary)}`));
    }

    lines.push("");
    return lines;
  }
}

import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowLeft, History, MoreHorizontal, Plus, Send, Trash2, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Topbar } from "@/components/dashboard-ui";
import { Avatar, PriorityBadge } from "@/components/board-ui";
import { UserMenu } from "@/components/user-menu";
import {
  GENERAL_DEPARTMENT,
  PRIORITIES,
  PRIORITY_META,
  dueMeta,
  type Priority,
} from "@/lib/board-constants";
import { getCurrentUserFn } from "@/lib/auth";
import {
  addCommentFn,
  createCardFn,
  createColumnFn,
  deleteCardFn,
  deleteColumnFn,
  getBoardFn,
  getCardActivityFn,
  listEmployeesFn,
  moveCardFn,
  renameColumnFn,
  updateCardFn,
} from "@/lib/tickets";

export const Route = createFileRoute("/boards/$boardId")({
  beforeLoad: async () => {
    const user = await getCurrentUserFn();
    if (!user) throw redirect({ to: "/login" });
    if (!user.boardsAccess) throw redirect({ to: "/" });
    return { user };
  },
  head: () => ({
    meta: [{ title: "Board — MSU Bookstore Analytics" }],
  }),
  component: BoardDetailPage,
});

interface BoardCard {
  id: string;
  boardId: string;
  columnId: string;
  title: string;
  description: string | null;
  priority: Priority;
  dueDate: string | null;
  position: number;
  createdAt: Date;
  updatedAt: Date;
  assigneeId: string | null;
  assigneeName: string | null;
  assigneeColor: string | null;
}
interface BoardColumn {
  id: string;
  boardId: string;
  name: string;
  position: number;
}
interface Employee {
  id: string;
  name: string;
  title: string | null;
  color: string;
}
interface BoardDetail {
  board: { id: string; name: string; description: string | null; departmentId: string | null };
  columns: BoardColumn[];
  cards: BoardCard[];
}

const EMPTY_COLUMNS: BoardColumn[] = [];
const EMPTY_CARDS: BoardCard[] = [];

function BoardDetailPage() {
  const { boardId } = Route.useParams();
  const { user } = Route.useRouteContext();
  const isAdmin = user.role === "admin";
  const queryClient = useQueryClient();

  const getBoard = useServerFn(getBoardFn);
  const listEmployees = useServerFn(listEmployeesFn);
  const createColumn = useServerFn(createColumnFn);
  const renameColumn = useServerFn(renameColumnFn);
  const deleteColumn = useServerFn(deleteColumnFn);
  const createCard = useServerFn(createCardFn);
  const moveCard = useServerFn(moveCardFn);
  const deleteCard = useServerFn(deleteCardFn);

  const boardQuery = useQuery({
    queryKey: ["board", boardId],
    queryFn: () => getBoard({ data: { boardId } }),
    refetchInterval: 15000,
  });
  const employeesQuery = useQuery({ queryKey: ["employees"], queryFn: () => listEmployees() });

  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [addCardColumnId, setAddCardColumnId] = useState<string | null>(null);
  const [addColumnOpen, setAddColumnOpen] = useState(false);

  const invalidateBoard = () => queryClient.invalidateQueries({ queryKey: ["board", boardId] });

  const createColumnMutation = useMutation({
    mutationFn: (name: string) => createColumn({ data: { boardId, name } }),
    onSuccess: () => {
      invalidateBoard();
      setAddColumnOpen(false);
    },
  });
  const renameColumnMutation = useMutation({
    mutationFn: (input: { columnId: string; name: string }) => renameColumn({ data: input }),
    onSuccess: invalidateBoard,
  });
  const deleteColumnMutation = useMutation({
    mutationFn: (columnId: string) => deleteColumn({ data: { columnId } }),
    onSuccess: invalidateBoard,
  });
  const createCardMutation = useMutation({
    mutationFn: (input: { columnId: string; title: string; description?: string }) =>
      createCard({
        data: {
          boardId,
          columnId: input.columnId,
          title: input.title,
          description: input.description,
        },
      }),
    onSuccess: () => {
      invalidateBoard();
      setAddCardColumnId(null);
    },
  });
  const moveCardMutation = useMutation({
    mutationFn: (input: { cardId: string; toColumnId: string; orderedCardIds: string[] }) =>
      moveCard({ data: input }),
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: ["board", boardId] });
      const prev = queryClient.getQueryData<BoardDetail>(["board", boardId]);
      if (prev) {
        const positionMap = new Map(input.orderedCardIds.map((id, i) => [id, i]));
        const nextCards = prev.cards.map((c) => {
          if (c.id === input.cardId) {
            return {
              ...c,
              columnId: input.toColumnId,
              position: positionMap.get(c.id) ?? c.position,
            };
          }
          if (positionMap.has(c.id)) {
            return { ...c, position: positionMap.get(c.id)! };
          }
          return c;
        });
        queryClient.setQueryData(["board", boardId], { ...prev, cards: nextCards });
      }
      return { prev };
    },
    onError: (_err, _input, context) => {
      if (context?.prev) queryClient.setQueryData(["board", boardId], context.prev);
    },
    onSettled: invalidateBoard,
  });
  const deleteCardMutation = useMutation({
    mutationFn: (cardId: string) => deleteCard({ data: { cardId } }),
    onSuccess: invalidateBoard,
  });

  const columns = useMemo(() => boardQuery.data?.columns ?? EMPTY_COLUMNS, [boardQuery.data]);
  const allCards = useMemo(() => boardQuery.data?.cards ?? EMPTY_CARDS, [boardQuery.data]);
  const employees = employeesQuery.data ?? [];

  const cardsByColumn = useMemo(() => {
    const map = new Map<string, BoardCard[]>();
    for (const col of columns) map.set(col.id, []);
    for (const c of allCards) {
      const arr = map.get(c.columnId);
      if (arr) arr.push(c);
    }
    for (const arr of map.values()) arr.sort((a, b) => a.position - b.position);
    return map;
  }, [columns, allCards]);

  function handleMoveCard(cardId: string, toColumnId: string) {
    const destIds = (cardsByColumn.get(toColumnId) ?? [])
      .filter((c) => c.id !== cardId)
      .map((c) => c.id);
    destIds.push(cardId);
    moveCardMutation.mutate({ cardId, toColumnId, orderedCardIds: destIds });
  }

  const activeCard = allCards.find((c) => c.id === activeCardId) ?? null;
  const addCardColumn = columns.find((c) => c.id === addCardColumnId) ?? null;

  if (boardQuery.isError) {
    return (
      <div>
        <Topbar active="Boards" />
        <div className="px-8 py-16 text-center text-sm text-muted-foreground">
          Board not found.{" "}
          <Link to="/boards" className="text-primary underline">
            Back to boards
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex flex-col h-screen">
      <Topbar active="Boards" />

      <div className="px-8 pt-6 pb-4 border-b border-border flex flex-wrap items-center gap-4 justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/boards"
            search={{ tab: boardQuery.data?.board.departmentId ?? GENERAL_DEPARTMENT }}
            className="size-8 grid place-items-center rounded-sm border border-border text-muted-foreground hover:text-foreground hover:border-border-strong shrink-0"
          >
            <ArrowLeft className="size-3.5" />
          </Link>
          <div className="min-w-0">
            <h1 className="font-display text-2xl tracking-tight truncate">
              {boardQuery.data?.board.name ?? "Loading…"}
            </h1>
            {boardQuery.data?.board.description && (
              <p className="text-xs text-muted-foreground truncate">
                {boardQuery.data.board.description}
              </p>
            )}
          </div>
        </div>

        <div className="shrink-0">
          <UserMenu user={user} />
        </div>
      </div>

      <div className="flex-1 overflow-x-auto overflow-y-hidden px-8 py-5">
        {boardQuery.isLoading ? (
          <div className="text-sm text-muted-foreground">Loading board…</div>
        ) : (
          <div className="flex gap-4 h-full items-start">
            {columns.map((col) => (
              <Column
                key={col.id}
                column={col}
                columns={columns}
                cards={cardsByColumn.get(col.id) ?? []}
                isAdmin={isAdmin}
                onMoveCard={handleMoveCard}
                movingCardId={
                  moveCardMutation.isPending ? moveCardMutation.variables?.cardId : undefined
                }
                onDeleteCard={(card) => {
                  if (confirm(`Delete "${card.title}"? This can't be undone.`)) {
                    deleteCardMutation.mutate(card.id);
                  }
                }}
                onOpenCard={setActiveCardId}
                onRename={(name) => renameColumnMutation.mutate({ columnId: col.id, name })}
                onDelete={() => {
                  const count = cardsByColumn.get(col.id)?.length ?? 0;
                  const msg =
                    count > 0
                      ? `Delete "${col.name}"? This removes ${count} card${count === 1 ? "" : "s"} in it.`
                      : `Delete "${col.name}"?`;
                  if (confirm(msg)) deleteColumnMutation.mutate(col.id);
                }}
                onOpenAddCard={() => setAddCardColumnId(col.id)}
              />
            ))}

            {isAdmin && (
              <AddColumn
                open={addColumnOpen}
                onOpen={() => setAddColumnOpen(true)}
                onClose={() => setAddColumnOpen(false)}
                onSubmit={(name) => createColumnMutation.mutate(name)}
                pending={createColumnMutation.isPending}
              />
            )}
          </div>
        )}
      </div>

      {activeCard && (
        <CardDetailDialog
          card={activeCard}
          employees={employees}
          boardId={boardId}
          isAdmin={isAdmin}
          onClose={() => setActiveCardId(null)}
        />
      )}

      {addCardColumn && (
        <AddCardDialog
          columnName={addCardColumn.name}
          onOpenChange={(v) => {
            if (!v) setAddCardColumnId(null);
          }}
          onSubmit={(title, description) =>
            createCardMutation.mutate({ columnId: addCardColumn.id, title, description })
          }
          pending={createCardMutation.isPending}
        />
      )}
    </div>
  );
}

function Column({
  column,
  columns,
  cards,
  isAdmin,
  onMoveCard,
  movingCardId,
  onDeleteCard,
  onOpenCard,
  onRename,
  onDelete,
  onOpenAddCard,
}: {
  column: BoardColumn;
  columns: BoardColumn[];
  cards: BoardCard[];
  isAdmin: boolean;
  onMoveCard: (cardId: string, toColumnId: string) => void;
  movingCardId: string | undefined;
  onDeleteCard: (card: BoardCard) => void;
  onOpenCard: (id: string) => void;
  onRename: (name: string) => void;
  onDelete: () => void;
  onOpenAddCard: () => void;
}) {
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(column.name);
  const [menuOpen, setMenuOpen] = useState(false);

  const submitName = () => {
    setEditingName(false);
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== column.name) onRename(trimmed);
    else setNameDraft(column.name);
  };

  return (
    <div className="w-[300px] shrink-0 flex flex-col max-h-full bg-surface border border-border rounded-md">
      <div className="px-3 pt-3 pb-2 flex items-center gap-2">
        {editingName && isAdmin ? (
          <input
            autoFocus
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={submitName}
            onKeyDown={(e) => {
              if (e.key === "Enter") submitName();
              if (e.key === "Escape") {
                setNameDraft(column.name);
                setEditingName(false);
              }
            }}
            className="flex-1 bg-card border border-border-strong rounded-sm px-2 h-7 text-[13px] focus:outline-none"
          />
        ) : isAdmin ? (
          <button
            onClick={() => setEditingName(true)}
            className="flex-1 text-left text-[13px] font-medium truncate hover:text-primary"
          >
            {column.name}
          </button>
        ) : (
          <span className="flex-1 text-[13px] font-medium truncate">{column.name}</span>
        )}
        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
          {cards.length}
        </span>
        {isAdmin && (
          <div className="relative">
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className="size-6 grid place-items-center rounded-sm text-muted-foreground hover:text-foreground hover:bg-surface-2"
            >
              <MoreHorizontal className="size-3.5" />
            </button>
            {menuOpen && (
              <div
                className="absolute right-0 top-7 z-10 w-36 bg-popover border border-border-strong rounded-sm shadow-lg py-1"
                onMouseLeave={() => setMenuOpen(false)}
              >
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete();
                  }}
                  className="w-full text-left px-3 py-1.5 text-[12px] text-negative hover:bg-surface-2 flex items-center gap-2"
                >
                  <Trash2 className="size-3" /> Delete column
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-2 min-h-[60px]">
        {cards.map((card) => (
          <Card
            key={card.id}
            card={card}
            columns={columns}
            isAdmin={isAdmin}
            onOpen={() => onOpenCard(card.id)}
            onMove={(toColumnId) => onMoveCard(card.id, toColumnId)}
            onDelete={() => onDeleteCard(card)}
            moving={movingCardId === card.id}
          />
        ))}
      </div>

      <div className="px-2 pb-2">
        <button
          onClick={onOpenAddCard}
          className="w-full flex items-center gap-1.5 px-2.5 py-2 text-[12px] text-muted-foreground hover:text-foreground hover:bg-surface-2 rounded-sm"
        >
          <Plus className="size-3.5" /> Add a card
        </button>
      </div>
    </div>
  );
}

function Card({
  card,
  columns,
  isAdmin,
  onOpen,
  onMove,
  onDelete,
  moving,
}: {
  card: BoardCard;
  columns: BoardColumn[];
  isAdmin: boolean;
  onOpen: () => void;
  onMove: (toColumnId: string) => void;
  onDelete: () => void;
  moving: boolean;
}) {
  const due = dueMeta(card.dueDate);
  return (
    <div
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter") onOpen();
      }}
      className="group relative w-full text-left mb-2 p-3 bg-card border border-border rounded-sm shadow-[var(--shadow-panel)] hover:border-border-strong cursor-pointer"
    >
      {isAdmin && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="absolute top-2 right-2 size-6 grid place-items-center rounded-sm text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-negative hover:border-negative/40 border border-transparent transition-all"
          aria-label={`Delete "${card.title}"`}
        >
          <Trash2 className="size-3.5" />
        </button>
      )}
      <div className="text-[13px] leading-snug pr-6">{card.title}</div>
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <PriorityBadge priority={card.priority} />
        <Avatar name={card.assigneeName} color={card.assigneeColor} size="xs" />
      </div>
      {due && (
        <div
          className={
            "mt-2 inline-flex font-mono text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-sm border " +
            (due.overdue
              ? "border-negative/40 text-negative"
              : due.dueSoon
                ? "border-accent/40 text-accent"
                : "border-border text-muted-foreground")
          }
        >
          Due {due.label}
        </div>
      )}
      {columns.length > 1 && (
        <div className="mt-2.5" onClick={(e) => e.stopPropagation()}>
          <span className="block mb-1 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
            Move to
          </span>
          <select
            value={card.columnId}
            disabled={moving}
            onChange={(e) => onMove(e.target.value)}
            className="w-full bg-surface border border-border rounded-sm px-2 h-7 text-[11px] focus:outline-none focus:border-border-strong disabled:opacity-50"
          >
            {columns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

function AddColumn({
  open,
  onOpen,
  onClose,
  onSubmit,
  pending,
}: {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onSubmit: (name: string) => void;
  pending: boolean;
}) {
  const [name, setName] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSubmit(name.trim());
    setName("");
  };
  if (!open) {
    return (
      <button
        onClick={onOpen}
        className="w-[260px] shrink-0 h-10 flex items-center gap-1.5 px-3 text-[12px] text-muted-foreground border border-dashed border-border rounded-md hover:text-foreground hover:border-border-strong"
      >
        <Plus className="size-3.5" /> Add column
      </button>
    );
  }
  return (
    <form
      onSubmit={submit}
      className="w-[260px] shrink-0 bg-surface border border-border rounded-md p-2 space-y-1.5"
    >
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
        placeholder="Column name…"
        className="w-full bg-card border border-border-strong rounded-sm px-2.5 h-8 text-[13px] focus:outline-none"
      />
      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={pending}
          className="h-7 px-3 text-[11px] font-mono uppercase tracking-wider bg-primary text-primary-foreground rounded-sm hover:opacity-90 disabled:opacity-50"
        >
          Add
        </button>
        <button
          type="button"
          onClick={onClose}
          className="size-7 grid place-items-center rounded-sm text-muted-foreground hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </form>
  );
}

function AddCardDialog({
  columnName,
  onOpenChange,
  onSubmit,
  pending,
}: {
  columnName: string;
  onOpenChange: (v: boolean) => void;
  onSubmit: (title: string, description?: string) => void;
  pending: boolean;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onSubmit(title.trim(), description.trim() || undefined);
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="bg-card border-border sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl tracking-tight font-normal">
            New card
          </DialogTitle>
          <DialogDescription>
            Adding to <span className="text-foreground">{columnName}</span>. Assignee, priority, and
            due date can be set after it's created.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <FieldBlock label="Title">
            <textarea
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit(e);
                }
              }}
              placeholder="Ticket title…"
              rows={2}
              className="w-full bg-surface border border-border rounded-sm px-3 py-2 text-[13px] resize-none focus:outline-none focus:border-border-strong"
            />
          </FieldBlock>
          <FieldBlock label="Description (optional)">
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Add more detail…"
              rows={3}
              className="w-full bg-surface border border-border rounded-sm px-3 py-2 text-[13px] resize-none focus:outline-none focus:border-border-strong"
            />
          </FieldBlock>
          <DialogFooter>
            <button
              type="submit"
              disabled={pending || !title.trim()}
              className="h-9 px-4 text-[12px] font-mono uppercase tracking-wider bg-primary text-primary-foreground rounded-sm hover:opacity-90 disabled:opacity-50"
            >
              {pending ? "Creating…" : "Create card"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CardDetailDialog({
  card,
  employees,
  boardId,
  isAdmin,
  onClose,
}: {
  card: BoardCard;
  employees: Employee[];
  boardId: string;
  isAdmin: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const updateCard = useServerFn(updateCardFn);
  const deleteCard = useServerFn(deleteCardFn);
  const addComment = useServerFn(addCommentFn);
  const getCardActivity = useServerFn(getCardActivityFn);

  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description ?? "");
  const [comment, setComment] = useState("");

  useEffect(() => {
    setTitle(card.title);
    setDescription(card.description ?? "");
  }, [card.id, card.title, card.description]);

  const invalidateBoard = () => queryClient.invalidateQueries({ queryKey: ["board", boardId] });
  const invalidateActivity = () =>
    queryClient.invalidateQueries({ queryKey: ["card-activity", card.id] });

  const updateMutation = useMutation({
    mutationFn: (patch: Record<string, unknown>) =>
      updateCard({ data: { cardId: card.id, ...patch } }),
    onSuccess: () => {
      invalidateBoard();
      invalidateActivity();
    },
  });
  const deleteMutation = useMutation({
    mutationFn: () => deleteCard({ data: { cardId: card.id } }),
    onSuccess: () => {
      invalidateBoard();
      onClose();
    },
  });
  const commentMutation = useMutation({
    mutationFn: (message: string) => addComment({ data: { cardId: card.id, message } }),
    onSuccess: () => {
      setComment("");
      invalidateActivity();
    },
  });

  const activityQuery = useQuery({
    queryKey: ["card-activity", card.id],
    queryFn: () => getCardActivity({ data: { cardId: card.id } }),
  });
  const [activityLogOpen, setActivityLogOpen] = useState(false);
  const comments = useMemo(
    () => activityQuery.data?.filter((a) => a.type === "comment") ?? [],
    [activityQuery.data],
  );
  const systemEvents = useMemo(
    () => activityQuery.data?.filter((a) => a.type === "system") ?? [],
    [activityQuery.data],
  );

  const submitComment = (e: FormEvent) => {
    e.preventDefault();
    if (!comment.trim()) return;
    commentMutation.mutate(comment.trim());
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="bg-card border-border sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2 pr-8">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => {
                if (title.trim() && title.trim() !== card.title) {
                  updateMutation.mutate({ title: title.trim() });
                } else {
                  setTitle(card.title);
                }
              }}
              className="flex-1 min-w-0 font-display text-xl tracking-tight bg-transparent focus:outline-none focus:bg-surface rounded-sm px-1 -mx-1"
            />
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  if (confirm(`Delete "${card.title}"? This can't be undone.`))
                    deleteMutation.mutate();
                }}
                className="shrink-0 size-7 grid place-items-center rounded-sm text-muted-foreground hover:text-negative hover:border-negative/40 border border-transparent"
                aria-label="Delete ticket"
              >
                <Trash2 className="size-3.5" />
              </button>
            )}
          </div>
          <DialogTitle className="sr-only">Edit ticket</DialogTitle>
          <DialogDescription className="sr-only">
            Edit ticket details, assignee, priority, due date, and activity.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <FieldBlock label="Assignee">
            <select
              value={card.assigneeId ?? ""}
              onChange={(e) => updateMutation.mutate({ assigneeId: e.target.value || null })}
              className={fieldClass}
            >
              <option value="">Unassigned</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </FieldBlock>
          <FieldBlock label="Priority">
            <select
              value={card.priority}
              onChange={(e) => updateMutation.mutate({ priority: e.target.value as Priority })}
              className={fieldClass}
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_META[p].label}
                </option>
              ))}
            </select>
          </FieldBlock>
          <FieldBlock label="Due date">
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={card.dueDate ?? ""}
                onChange={(e) => updateMutation.mutate({ dueDate: e.target.value || null })}
                className={fieldClass}
              />
            </div>
          </FieldBlock>
        </div>

        <FieldBlock label="Description">
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onBlur={() => {
              const next = description.trim() || null;
              if (next !== (card.description ?? null)) {
                updateMutation.mutate({ description: next });
              }
            }}
            rows={4}
            placeholder="Add more detail…"
            className="w-full bg-surface border border-border rounded-sm px-3 py-2 text-[13px] resize-none focus:outline-none focus:border-border-strong"
          />
        </FieldBlock>

        <div className="pt-2 border-t border-border">
          <div className="flex items-center justify-between mb-3">
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
              Comments
            </div>
            <button
              type="button"
              onClick={() => setActivityLogOpen(true)}
              className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <History className="size-3" /> Activity log
            </button>
          </div>
          <div className="space-y-3 max-h-56 overflow-y-auto pr-1">
            {comments.length === 0 && (
              <div className="text-[12px] text-muted-foreground">No comments yet.</div>
            )}
            {comments.map((a) => (
              <div key={a.id} className="flex items-start gap-2.5">
                <Avatar name={a.employeeName} color={a.employeeColor} size="xs" />
                <div className="min-w-0">
                  <div className="text-[12px]">
                    <span className="font-medium">{a.employeeName ?? "Someone"}</span> {a.message}
                  </div>
                  <div className="font-mono text-[9px] text-muted-foreground mt-0.5">
                    {new Date(a.createdAt).toLocaleString("en", {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={submitComment} className="mt-3 flex items-center gap-2">
            <input
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Add a comment…"
              className="flex-1 bg-surface border border-border rounded-sm px-3 h-9 text-[13px] focus:outline-none focus:border-border-strong"
            />
            <button
              type="submit"
              disabled={commentMutation.isPending}
              className="size-9 grid place-items-center rounded-sm bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              <Send className="size-3.5" />
            </button>
          </form>
        </div>
      </DialogContent>

      <Dialog open={activityLogOpen} onOpenChange={setActivityLogOpen}>
        <DialogContent className="bg-card border-border sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-xl tracking-tight font-normal">
              Activity log
            </DialogTitle>
            <DialogDescription>
              System-recorded changes to this ticket, for auditing — separate from comments.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
            {systemEvents.length === 0 && (
              <div className="text-[12px] text-muted-foreground">No recorded activity yet.</div>
            )}
            {systemEvents.map((a) => (
              <div key={a.id} className="flex items-start gap-2.5">
                <span className="size-5 grid place-items-center text-muted-foreground shrink-0">
                  ·
                </span>
                <div className="min-w-0">
                  <div className="text-[12px] text-muted-foreground">{a.message}</div>
                  <div className="font-mono text-[9px] text-muted-foreground mt-0.5">
                    {new Date(a.createdAt).toLocaleString("en", {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}

const fieldClass =
  "w-full bg-surface border border-border rounded-sm px-3 h-9 text-[13px] placeholder:text-muted-foreground/70 focus:outline-none focus:border-border-strong";

function FieldBlock({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block mb-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}

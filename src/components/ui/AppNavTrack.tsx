"use client";

import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ElementType,
  type ReactNode,
} from "react";

const joinClasses = (...classNames: Array<string | undefined | false>) =>
  classNames.filter(Boolean).join(" ");

type AppNavTrackProps<T extends ElementType = "div"> = {
  as?: T;
  children?: ReactNode;
  className?: string;
} & Omit<ComponentPropsWithoutRef<T>, "as" | "children" | "className">;

type AppNavTrackItemProps = {
  as?: ElementType;
  active?: boolean;
  children?: ReactNode;
  className?: string;
  activeClassName?: string;
  inactiveClassName?: string;
} & Record<string, unknown>;

export function AppNavTrack<T extends ElementType = "div">({
  as,
  children,
  className,
  ...props
}: AppNavTrackProps<T>) {
  const Component = (as || "div") as ElementType;
  const resolvedClassName = joinClasses("app-nav-track", className);

  return (
    <Component className={resolvedClassName} {...props}>
      {children}
    </Component>
  );
}

export const AppNavTrackItem = forwardRef<HTMLElement, AppNavTrackItemProps>(
  function AppNavTrackItemInner(
    {
      as,
      active = false,
      children,
      className,
      activeClassName,
      inactiveClassName,
      ...props
    },
    ref
  ) {
    const Component = (as || "button") as ElementType;
    const resolvedStateClass = active
      ? typeof activeClassName === "string"
        ? activeClassName
        : "border border-[var(--app-primary-border-strong)] bg-white text-[var(--app-primary-ink)]"
      : typeof inactiveClassName === "string"
        ? inactiveClassName
        : "border border-transparent text-slate-600 hover:border-[var(--app-primary-border)] hover:bg-[var(--app-primary-surface)] hover:text-[var(--app-primary-ink)]";
    const resolvedCustomClassName =
      typeof className === "string" ? className : undefined;
    const resolvedClassName = joinClasses(
      "type-ui flex shrink-0 items-center gap-2 rounded-2xl transition-all",
      resolvedStateClass,
      resolvedCustomClassName
    );

    return (
      <Component
        ref={ref}
        className={resolvedClassName}
        data-active={active ? "true" : "false"}
        {...(props as ComponentPropsWithoutRef<"button">)}
      >
        {children}
      </Component>
    );
  }
);

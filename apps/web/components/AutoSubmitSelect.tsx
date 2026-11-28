"use client";

import type { ComponentProps } from "react";

/**
 * A filter dropdown that applies itself: choosing an option submits its form (a GET, so the
 * choice lands in the address). Without script, the form's own button does the same.
 */
export function AutoSubmitSelect(props: ComponentProps<"select">) {
  return (
    <select
      {...props}
      onChange={(e) => {
        props.onChange?.(e);
        e.currentTarget.form?.requestSubmit();
      }}
    />
  );
}

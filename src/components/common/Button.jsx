import { forwardRef } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "../../utils/cn";
const variants = {
	primary: "btn-primary bg-pill text-pill-ink hover:opacity-90 disabled:hover:opacity-50",
	secondary: "bg-surface text-ink border border-line shadow-soft hover:border-line-strong hover:bg-surface-2",
	outline: "border border-line-strong text-ink hover:bg-surface-2",
	ghost: "text-muted hover:text-ink hover:bg-surface-2",
	danger: "bg-danger text-white hover:opacity-90",
};
const sizes = {
	sm: "h-8 px-3 text-[13px] gap-1.5 rounded-lg",
	md: "h-10 px-4 text-sm gap-2 rounded-lg",
	lg: "h-12 px-6 text-[15px] gap-2 rounded-xl",
	icon: "h-9 w-9 rounded-lg",
	"icon-sm": "h-7 w-7 rounded-md",
};
export const Button = forwardRef(function Button(
	{ variant = "secondary", size = "md", loading, icon, className, children, disabled, type = "button", ...rest },
	ref,
) {
	return (
		<button
			ref={ref}
			type={type}
			disabled={disabled || loading}
			className={cn(
				"inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-[background-color,border-color,color,opacity,transform] duration-150 select-none active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100",
				variants[variant],
				sizes[size],
				className,
			)}
			{...rest}
		>
			{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
			{children}
		</button>
	);
});

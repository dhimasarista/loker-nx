import Image from "next/image";

export function Logo({
  className,
  size = 36,
  ...props
}: {
  className?: string;
  size?: number;
} & Omit<React.ComponentProps<typeof Image>, "src" | "alt">) {
  return (
    <Image
      src="/assets/logo.svg"
      alt="Logo Loker"
      width={size}
      height={size}
      className={className}
      {...props}
    />
  );
}

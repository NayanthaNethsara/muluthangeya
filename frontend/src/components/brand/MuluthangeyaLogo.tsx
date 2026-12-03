import Image from "next/image";

interface MuluthangeyaLogoProps {
  className?: string;
}

export function MuluthangeyaLogo({
  className = "h-10 w-auto",
}: MuluthangeyaLogoProps) {
  return (
    <Image
      src="/muluthangeya-logo.png"
      alt="Muluthangeya"
      width={2752}
      height={1536}
      unoptimized
      className={className}
    />
  );
}

// Image tool catalog — metadata for the /image hub page.
// Each tool maps to a runner key handled by the image tool dialog.

export type ImageToolCategory = "Optimize" | "AI" | "Convert" | "Edit"

export interface ImageToolDef {
  slug: string
  title: string
  blurb: string
  category: ImageToolCategory
  icon: string // lucide icon name
  accept: string // file input accept attr
  multiple?: boolean
}

export const IMAGE_CATEGORIES: ImageToolCategory[] = ["Optimize", "AI", "Convert", "Edit"]

const IMG = "image/jpeg,image/png,image/webp,image/avif,image/gif"

export const IMAGE_TOOLS: ImageToolDef[] = [
  // Optimize
  {
    slug: "compress",
    title: "Compress image",
    blurb: "Shrink JPG, PNG or WebP file size with a quality slider — in your browser.",
    category: "Optimize",
    icon: "Minimize2",
    accept: IMG,
    multiple: true,
  },

  // AI
  {
    slug: "remove-bg",
    title: "Remove background",
    blurb: "Erase the background automatically and get a transparent PNG — an AI model runs locally in your browser.",
    category: "AI",
    icon: "Eraser",
    accept: IMG,
    multiple: true,
  },

  // Convert
  {
    slug: "to-jpg",
    title: "Convert to JPG",
    blurb: "Turn PNG, WebP, AVIF or GIF images into JPG (browser-supported formats).",
    category: "Convert",
    icon: "FileImage",
    accept: IMG,
    multiple: true,
  },
  {
    slug: "to-png",
    title: "Convert to PNG",
    blurb: "Turn any image into a lossless PNG with transparency preserved.",
    category: "Convert",
    icon: "FileImage",
    accept: IMG,
    multiple: true,
  },
  {
    slug: "to-webp",
    title: "Convert to WebP",
    blurb: "Convert to modern WebP for smaller files at the same quality.",
    category: "Convert",
    icon: "FileImage",
    accept: IMG,
    multiple: true,
  },

  // Edit
  {
    slug: "resize",
    title: "Resize image",
    blurb: "Set a new width and/or height, optionally keeping the aspect ratio.",
    category: "Edit",
    icon: "Scaling",
    accept: IMG,
    multiple: true,
  },
  {
    slug: "crop",
    title: "Crop image",
    blurb: "Center-crop to an exact width and height.",
    category: "Edit",
    icon: "Crop",
    accept: IMG,
    multiple: true,
  },
  {
    slug: "rotate",
    title: "Rotate image",
    blurb: "Rotate 90, 180 or 270 degrees.",
    category: "Edit",
    icon: "RotateCw",
    accept: IMG,
    multiple: true,
  },
  {
    slug: "flip",
    title: "Flip image",
    blurb: "Mirror an image horizontally or vertically.",
    category: "Edit",
    icon: "FlipHorizontal2",
    accept: IMG,
    multiple: true,
  },
  {
    slug: "grayscale",
    title: "Grayscale",
    blurb: "Convert an image to black and white.",
    category: "Edit",
    icon: "Contrast",
    accept: IMG,
    multiple: true,
  },
]

export function imageToolsByCategory(category: ImageToolCategory): ImageToolDef[] {
  return IMAGE_TOOLS.filter((t) => t.category === category)
}

export function findImageTool(slug: string): ImageToolDef | undefined {
  return IMAGE_TOOLS.find((t) => t.slug === slug)
}

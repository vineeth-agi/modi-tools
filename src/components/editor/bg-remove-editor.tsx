import { useEffect, useRef, useState, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { EraserIcon, BrushIcon, Undo2Icon, CheckIcon, XIcon } from "lucide-react"
import { cn } from "@/lib/utils"

export function BgRemoveEditor({
  original,
  cutout,
  onComplete,
  onCancel,
}: {
  original: ImageBitmap
  cutout: ImageBitmap
  onComplete: (bmp: ImageBitmap) => void
  onCancel: () => void
}) {
  const [mode, setMode] = useState<"erase" | "restore">("erase")
  const [brushSize, setBrushSize] = useState(40)

  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null)
  const [canvasScale, setCanvasScale] = useState(1)
  const [isHovering, setIsHovering] = useState(false)

  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  
  // Hidden canvas to store the actual mask (alpha channel)
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null)
  
  // History for undo
  const historyRef = useRef<ImageData[]>([])

  const [isDrawing, setIsDrawing] = useState(false)
  const lastPos = useRef<{ x: number; y: number } | null>(null)

  // Initialize
  useEffect(() => {
    const w = original.width
    const h = original.height

    // Setup hidden mask canvas
    const mCanvas = document.createElement("canvas")
    mCanvas.width = w
    mCanvas.height = h
    const mCtx = mCanvas.getContext("2d", { willReadFrequently: true })!
    
    // The AI cutout has transparency. We draw it to the mask.
    // Opaque parts = keep, Transparent parts = remove.
    mCtx.drawImage(cutout, 0, 0)
    maskCanvasRef.current = mCanvas
    
    // Save initial state to history
    historyRef.current = [mCtx.getImageData(0, 0, w, h)]

    // Setup visible render canvas
    const canvas = canvasRef.current!
    canvas.width = w
    canvas.height = h
    
    render()
  }, [original, cutout])

  const render = useCallback(() => {
    const canvas = canvasRef.current
    const maskCanvas = maskCanvasRef.current
    if (!canvas || !maskCanvas || !original) return

    const ctx = canvas.getContext("2d")!
    const w = canvas.width
    const h = canvas.height

    ctx.clearRect(0, 0, w, h)
    
    // Draw original
    ctx.drawImage(original, 0, 0)
    
    // Apply mask
    ctx.globalCompositeOperation = "destination-in"
    ctx.drawImage(maskCanvas, 0, 0)
    ctx.globalCompositeOperation = "source-over"
  }, [original])

  const saveHistory = () => {
    const maskCanvas = maskCanvasRef.current
    if (!maskCanvas) return
    const mCtx = maskCanvas.getContext("2d")!
    historyRef.current.push(mCtx.getImageData(0, 0, maskCanvas.width, maskCanvas.height))
    if (historyRef.current.length > 20) historyRef.current.shift()
  }

  const undo = () => {
    if (historyRef.current.length <= 1) return
    historyRef.current.pop() // remove current
    const prevState = historyRef.current[historyRef.current.length - 1]
    const maskCanvas = maskCanvasRef.current
    if (maskCanvas) {
      maskCanvas.getContext("2d")!.putImageData(prevState, 0, 0)
      render()
    }
  }

  // Drawing handlers
  const getPos = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    
    let clientX, clientY
    if ("touches" in e) {
      clientX = e.touches[0].clientX
      clientY = e.touches[0].clientY
    } else {
      clientX = (e as React.MouseEvent).clientX
      clientY = (e as React.MouseEvent).clientY
    }

    const scaleX = canvas.width / rect.width
    const scaleY = canvas.height / rect.height

    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    }
  }

  const handlePointerDown = (e: React.MouseEvent | React.TouchEvent) => {
    setIsDrawing(true)
    const pos = getPos(e)
    if (pos) {
      lastPos.current = pos
      drawOnMask(pos.x, pos.y, pos.x, pos.y)
    }
  }

  const handlePointerMove = (e: React.MouseEvent | React.TouchEvent) => {
    let clientX, clientY
    if ("touches" in e) {
      clientX = e.touches[0].clientX
      clientY = e.touches[0].clientY
    } else {
      clientX = (e as React.MouseEvent).clientX
      clientY = (e as React.MouseEvent).clientY
    }

    setCursorPos({ x: clientX, y: clientY })
    if (canvasRef.current) {
      setCanvasScale(canvasRef.current.getBoundingClientRect().width / canvasRef.current.width)
    }

    if (!isDrawing) return
    const pos = getPos(e)
    if (pos && lastPos.current) {
      drawOnMask(lastPos.current.x, lastPos.current.y, pos.x, pos.y)
      lastPos.current = pos
    }
  }

  const handlePointerUp = () => {
    if (isDrawing) {
      setIsDrawing(false)
      lastPos.current = null
      saveHistory()
    }
  }

  const drawOnMask = (x1: number, y1: number, x2: number, y2: number) => {
    const maskCanvas = maskCanvasRef.current
    if (!maskCanvas) return
    const ctx = maskCanvas.getContext("2d")!
    
    ctx.beginPath()
    ctx.lineCap = "round"
    ctx.lineJoin = "round"
    ctx.lineWidth = brushSize

    if (mode === "erase") {
      ctx.globalCompositeOperation = "destination-out"
      ctx.strokeStyle = "rgba(0,0,0,1)" // must be opaque
    } else {
      ctx.globalCompositeOperation = "source-over"
      ctx.strokeStyle = "rgba(0,0,0,1)" // opaque stroke restores alpha to 1
    }

    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
    
    render()
  }

  const handleComplete = async () => {
    const canvas = canvasRef.current
    if (!canvas) return
    // create image bitmap from the currently rendered canvas
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"))
    if (blob) {
      const bmp = await createImageBitmap(blob)
      onComplete(bmp)
    }
  }

  return (
    <div className="flex flex-col gap-4 animate-in fade-in zoom-in-95">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 bg-card p-2 shadow-sm">
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant={mode === "erase" ? "default" : "ghost"}
            size="sm"
            onClick={() => setMode("erase")}
            className="h-8 gap-1.5 px-3"
          >
            <EraserIcon className="size-3.5" /> Erase
          </Button>
          <Button
            type="button"
            variant={mode === "restore" ? "default" : "ghost"}
            size="sm"
            onClick={() => setMode("restore")}
            className="h-8 gap-1.5 px-3"
          >
            <BrushIcon className="size-3.5" /> Restore
          </Button>
          <div className="mx-2 h-4 w-px bg-border" />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={undo}
            disabled={historyRef.current.length <= 1}
            className="h-8 gap-1.5 px-2 text-muted-foreground"
          >
            <Undo2Icon className="size-3.5" /> Undo
          </Button>
        </div>
        
        <div className="flex items-center gap-3 px-2">
          <span className="text-xs font-medium text-muted-foreground">Brush Size</span>
          <input
            type="range"
            min="5"
            max="150"
            value={brushSize}
            onChange={(e) => setBrushSize(parseInt(e.target.value))}
            className="w-24 accent-primary"
          />
        </div>

        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} className="h-8 gap-1.5">
            <XIcon className="size-3.5" /> Cancel
          </Button>
          <Button type="button" size="sm" onClick={handleComplete} className="h-8 gap-1.5">
            <CheckIcon className="size-3.5" /> Apply mask
          </Button>
        </div>
      </div>

      {/* Editor Canvas */}
      <div 
        ref={containerRef}
        className="relative flex min-h-[400px] w-full items-center justify-center overflow-hidden rounded-xl border border-border/40 bg-black/5"
        style={{ touchAction: "none" }} // Prevent scrolling while drawing
      >
        {/* Checkered background pattern */}
        <div 
          className="absolute inset-0 z-0 opacity-20"
          style={{
            backgroundImage: "url(\"data:image/svg+xml,%3Csvg width='24' height='24' viewBox='0 0 24 24' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M0 0h12v12H0zm12 12h12v12H12z' fill='%23000' fill-rule='evenodd' fill-opacity='.1'/%3E%3Cpath d='M12 0h12v12H12zM0 12h12v12H0z' fill='%23fff' fill-rule='evenodd' fill-opacity='.1'/%3E%3C/svg%3E\")",
            backgroundSize: "24px 24px"
          }}
        />
        
        {/* Faint original image underneath for restore reference */}
        {original && (
          <canvas
            className="absolute z-0 max-h-[60vh] max-w-full object-contain opacity-40 blur-[1px] grayscale transition-opacity"
            ref={(c) => {
              if (c) {
                c.width = original.width
                c.height = original.height
                c.getContext("2d")?.drawImage(original, 0, 0)
              }
            }}
          />
        )}

        <canvas
          ref={canvasRef}
          onMouseEnter={() => setIsHovering(true)}
          onMouseDown={handlePointerDown}
          onMouseMove={handlePointerMove}
          onMouseUp={handlePointerUp}
          onMouseLeave={() => {
            setIsHovering(false)
            handlePointerUp()
          }}
          onTouchStart={(e) => {
            setIsHovering(true)
            handlePointerDown(e)
          }}
          onTouchMove={handlePointerMove}
          onTouchEnd={() => {
            setIsHovering(false)
            handlePointerUp()
          }}
          className="relative z-10 max-h-[60vh] max-w-full cursor-none object-contain touch-none drop-shadow-2xl"
        />
      </div>
      
      {/* Custom Brush Cursor */}
      {isHovering && cursorPos && (
        <div
          className="pointer-events-none fixed z-50 rounded-full border-2 border-white mix-blend-difference"
          style={{
            width: brushSize * canvasScale,
            height: brushSize * canvasScale,
            left: cursorPos.x,
            top: cursorPos.y,
            transform: "translate(-50%, -50%)",
            opacity: 0.8,
            boxShadow: "0 0 0 1px rgba(0,0,0,0.5), inset 0 0 0 1px rgba(0,0,0,0.5)",
          }}
        />
      )}

      <p className="text-center text-xs text-muted-foreground">
        Use the brush to refine the edges. Restoring brings back the original background.
      </p>
    </div>
  )
}

#!/usr/bin/env swift

import AppKit

let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let sourceURL = root.appendingPathComponent("DishGuru/store-assets/apple/concepts/01-office-reaction-5244x2950.png")
let iconURL = root.appendingPathComponent("DishGuru/assets/images/app-store-icon.png")
let outputURL = root.appendingPathComponent("DishGuru/store-assets/apple/dishguru-product-page-5244x2950-safe-v4.png")

guard let source = NSImage(contentsOf: sourceURL), let icon = NSImage(contentsOf: iconURL) else {
    fatalError("Could not load the source image or DishGuru icon")
}

let canvasSize = NSSize(width: 5244, height: 2950)
guard let bitmap = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: Int(canvasSize.width),
    pixelsHigh: Int(canvasSize.height),
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
), let context = NSGraphicsContext(bitmapImageRep: bitmap) else {
    fatalError("Could not create the render context")
}
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = context

source.draw(
    in: NSRect(origin: .zero, size: canvasSize),
    from: NSRect(origin: .zero, size: source.size),
    operation: .copy,
    fraction: 1
)

func rectFromTop(x: CGFloat, y: CGFloat, width: CGFloat, height: CGFloat) -> NSRect {
    NSRect(x: x, y: canvasSize.height - y - height, width: width, height: height)
}

let copyPanel = NSBezierPath(
    // Apple's universal safe area is 1402 x 962 at x: 1921, y: 660.
    roundedRect: rectFromTop(x: 1921, y: 660, width: 1402, height: 962),
    xRadius: 64,
    yRadius: 64
)
NSColor.black.withAlphaComponent(0.42).setFill()
copyPanel.fill()

func drawText(
    _ text: String,
    rect: NSRect,
    font: NSFont,
    color: NSColor,
    alignment: NSTextAlignment,
    rtl: Bool = false,
    shadow: Bool = true
) {
    let paragraph = NSMutableParagraphStyle()
    paragraph.alignment = alignment
    paragraph.lineBreakMode = .byWordWrapping
    paragraph.lineSpacing = 10
    if rtl { paragraph.baseWritingDirection = .rightToLeft }

    var attributes: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: color,
        .paragraphStyle: paragraph,
    ]
    if shadow {
        let textShadow = NSShadow()
        textShadow.shadowColor = NSColor.black.withAlphaComponent(0.72)
        textShadow.shadowBlurRadius = 16
        textShadow.shadowOffset = NSSize(width: 0, height: -6)
        attributes[.shadow] = textShadow
    }
    NSAttributedString(string: text, attributes: attributes).draw(in: rect)
}

let iconRect = rectFromTop(x: 2035, y: 735, width: 185, height: 185)
NSGraphicsContext.saveGraphicsState()
NSBezierPath(roundedRect: iconRect, xRadius: 62, yRadius: 62).addClip()
icon.draw(in: iconRect, from: NSRect(origin: .zero, size: icon.size), operation: .sourceOver, fraction: 1)
NSGraphicsContext.restoreGraphicsState()

drawText(
    "DishGuru",
    rect: rectFromTop(x: 2260, y: 750, width: 930, height: 180),
    font: NSFont.systemFont(ofSize: 150, weight: .heavy),
    color: .white,
    alignment: .left
)

let hebrewFont = NSFont(name: "Arial Hebrew", size: 105)
    ?? NSFont(name: "SF Hebrew", size: 105)
    ?? NSFont.systemFont(ofSize: 105, weight: .bold)
let hebrewBold = NSFontManager.shared.convert(hebrewFont, toHaveTrait: .boldFontMask)

drawText(
    "מצלמים ומדרגים\nמשלוחים",
    rect: rectFromTop(x: 1995, y: 970, width: 1255, height: 245),
    font: hebrewBold,
    color: NSColor(calibratedRed: 1.0, green: 0.43, blue: 0.08, alpha: 1),
    alignment: .right,
    rtl: true
)

drawText(
    "כדי שכולם במשרד\nיידעו ממי שווה להזמין!",
    rect: rectFromTop(x: 1995, y: 1260, width: 1255, height: 260),
    font: hebrewBold,
    color: .white,
    alignment: .right,
    rtl: true
)

context.flushGraphics()
NSGraphicsContext.restoreGraphicsState()

guard let png = bitmap.representation(using: .png, properties: [.compressionFactor: 0.92]) else {
    fatalError("Could not render the final PNG")
}

try png.write(to: outputURL)
print(outputURL.path)

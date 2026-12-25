// Run from the project root with the Android build JDK: java scripts/GenerateTvIcons.java
// Each 24-unit design becomes an antialiased alpha mask. React Native applies the theme color.
import java.awt.*;
import java.awt.geom.*;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.file.*;
import java.util.function.Consumer;
import javax.imageio.ImageIO;

class GenerateTvIcons {
  private static final Path DEST = Path.of("assets", "tv-icons");

  private static void icon(String name, Consumer<Graphics2D> draw) throws IOException {
    var image = new BufferedImage(96, 96, BufferedImage.TYPE_INT_ARGB);
    var graphics = image.createGraphics();
    graphics.scale(4, 4);
    graphics.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
    graphics.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE);
    graphics.setColor(Color.WHITE);
    graphics.setStroke(new BasicStroke(2, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
    draw.accept(graphics);
    graphics.dispose();
    ImageIO.write(image, "png", DEST.resolve(name + ".png").toFile());
  }

  private static Shape path(double... coordinates) {
    var path = new Path2D.Double();
    path.moveTo(coordinates[0], coordinates[1]);
    for (int index = 2; index < coordinates.length; index += 2)
      path.lineTo(coordinates[index], coordinates[index + 1]);
    return path;
  }

  public static void main(String[] args) throws IOException {
    Files.createDirectories(DEST);
    icon("sources", pen -> {
      pen.drawLine(3, 5, 21, 5);
      pen.drawLine(3, 12, 12, 12);
      pen.drawLine(3, 19, 12, 19);
      pen.fill(path(16, 11, 23, 15.5, 16, 20));
    });
    icon("playback", pen -> pen.fill(path(6, 2.5, 21, 12, 6, 21.5)));
    icon("display", pen -> {
      pen.drawRoundRect(2, 4, 20, 13, 4, 4);
      pen.drawLine(8, 21, 16, 21);
    });
    icon("diagnostics", pen -> pen.draw(path(2, 12, 7, 12, 10, 4, 14, 20, 17, 12, 22, 12)));
    icon("about", pen -> {
      pen.drawOval(2, 2, 20, 20);
      pen.fillOval(10, 6, 4, 4);
      pen.drawLine(12, 12, 12, 17);
    });
    icon("file", pen -> {
      pen.draw(path(4, 2, 14, 2, 20, 8, 20, 22, 4, 22, 4, 2));
      pen.draw(path(14, 2, 14, 8, 20, 8));
      pen.drawLine(8, 12, 16, 12);
      pen.drawLine(8, 16, 14, 16);
    });
    icon("network", pen -> {
      pen.drawOval(2, 2, 20, 20);
      pen.drawOval(8, 2, 8, 20);
      pen.drawLine(2, 12, 22, 12);
    });
    icon("edit", pen -> {
      pen.draw(path(3, 21, 4.5, 15.5, 17.5, 2.5, 21.5, 6.5, 8.5, 19.5, 3, 21));
      pen.drawLine(15, 5, 19, 9);
    });
    icon("search", pen -> {
      pen.drawOval(3, 3, 14, 14);
      pen.drawLine(15, 15, 21, 21);
    });
    icon("plus", pen -> {
      pen.drawLine(3, 12, 21, 12);
      pen.drawLine(12, 3, 12, 21);
    });
    icon("chevron", pen -> pen.draw(path(9, 5, 16, 12, 9, 19)));
    icon("check", pen -> {
      pen.setStroke(new BasicStroke(3, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
      pen.draw(path(3, 12, 9, 18, 21, 6));
    });
    icon("minus", pen -> pen.fillRoundRect(3, 10, 18, 4, 4, 4));
    icon("close", pen -> {
      pen.drawLine(6, 6, 18, 18);
      pen.drawLine(18, 6, 6, 18);
    });
    Shape starShape = path(
      12, 2.5,
      14.95, 8.5,
      21.55, 9.45,
      16.78, 14.1,
      17.9, 20.65,
      12, 17.55,
      6.1, 20.65,
      7.22, 14.1,
      2.45, 9.45,
      9.05, 8.5,
      12, 2.5
    );
    icon("star", pen -> pen.draw(starShape));
    icon("star-filled", pen -> {
      pen.fill(starShape);
      pen.draw(starShape);
    });
  }
}

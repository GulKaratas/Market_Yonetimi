namespace MarketApi.Models;

public class MarketPrice
{
    public Guid Id { get; set; } = Guid.NewGuid();

    public Guid? ProductId { get; set; }

    public Product? Product { get; set; }

    public required string Barcode { get; set; }

    public required string MarketName { get; set; }

    public decimal Price { get; set; }

    public string Currency { get; set; } = "TRY";

    public DateTime LastUpdated { get; set; } = DateTime.UtcNow;

    public string Source { get; set; } = "api";
}

public class PriceHistoryEntry
{
    public Guid Id { get; set; } = Guid.NewGuid();

    public Guid ProductId { get; set; }

    public Product? Product { get; set; }

    public decimal PurchasePrice { get; set; }

    public decimal SalePrice { get; set; }

    public DateTime ChangedAt { get; set; } = DateTime.UtcNow;

    public string? Note { get; set; }
}
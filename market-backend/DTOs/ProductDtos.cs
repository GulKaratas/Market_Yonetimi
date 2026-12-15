using System.ComponentModel.DataAnnotations;
using MarketApi.Models;

namespace MarketApi.DTOs;

public class CreateProductDto
{
    [Required(ErrorMessage = "Ürün adı zorunludur.")]
    [StringLength(200, MinimumLength = 3, ErrorMessage = "Ürün adı 3-200 karakter olmalı.")]
    public string Name { get; set; } = "";

    [Required(ErrorMessage = "Barkod zorunludur.")]
    [RegularExpression(@"^\d{8,14}$", ErrorMessage = "Barkod 8-14 haneli rakam olmalı.")]
    public string Barcode { get; set; } = "";

    public string Brand { get; set; } = "";

    /// <summary>Görünen kategori adı (yoksa adından bulunur/oluşturulur).</summary>
    public string Category { get; set; } = "Diğer";

    /// <summary>Opsiyonel kategori kimliği (GUID metni).</summary>
    public string? CategoryId { get; set; }

    public string Unit { get; set; } = "Adet";

    public decimal PurchasePrice { get; set; }

    public decimal SalePrice { get; set; }

    public decimal StockQuantity { get; set; }

    public string? ImageUrl { get; set; }
}

public class UpdateProductDto
{
    [StringLength(200, MinimumLength = 3)]
    public string? Name { get; set; }

    [RegularExpression(@"^\d{8,14}$")]
    public string? Barcode { get; set; }

    public string? Brand { get; set; }

    public string? Category { get; set; }

    public string? CategoryId { get; set; }

    public string? Unit { get; set; }

    public decimal? PurchasePrice { get; set; }

    public decimal? SalePrice { get; set; }

    public decimal? StockQuantity { get; set; }

    public string? ImageUrl { get; set; }
}

public record ProductResponse(
    Guid Id,
    string Name,
    string Barcode,
    string Brand,
    string Category,
    Guid? CategoryId,
    string Unit,
    decimal PurchasePrice,
    decimal SalePrice,
    decimal StockQuantity,
    string? ImageUrl,
    DateTime CreatedAt,
    DateTime UpdatedAt);

public record PriceHistoryResponse(
    Guid Id,
    Guid ProductId,
    decimal PurchasePrice,
    decimal SalePrice,
    DateTime ChangedAt,
    string? Note);

public static class ProductMapping
{
    public static ProductResponse ToResponse(this Product product) =>
        new(
            product.Id,
            product.Name,
            product.Barcode,
            product.Brand,
            product.Category?.Name ?? "",
            product.CategoryId,
            product.Unit,
            product.PurchasePrice,
            product.SalePrice,
            product.StockQuantity,
            product.ImageUrl,
            product.CreatedAt,
            product.UpdatedAt);

    public static PriceHistoryResponse ToResponse(this PriceHistoryEntry entry) =>
        new(
            entry.Id,
            entry.ProductId,
            entry.PurchasePrice,
            entry.SalePrice,
            entry.ChangedAt,
            entry.Note);
}
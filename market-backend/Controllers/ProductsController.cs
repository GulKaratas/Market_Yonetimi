using MarketApi.Data;
using Microsoft.AspNetCore.Authorization;
using MarketApi.DTOs;
using MarketApi.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MarketApi.Controllers;

[ApiController]
[Route("api/products")]
public class ProductsController : ControllerBase
{
    private readonly MarketDbContext _db;

    public ProductsController(MarketDbContext db)
    {
        _db = db;
    }

    [HttpGet]
    public async Task<ActionResult<IEnumerable<ProductResponse>>> GetAll()
    {
        var products = await _db.Products
            .Include(p => p.Category)
            .OrderByDescending(p => p.CreatedAt)
            .ToListAsync();
        return Ok(products.Select(p => p.ToResponse()).ToList());
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<ProductResponse>> GetById(Guid id)
    {
        var product = await FindWithCategoryAsync(id);
        if (product is null)
        {
            return NotFound(new { message = "Ürün bulunamadı." });
        }
        return Ok(product.ToResponse());
    }

    [HttpGet("barcode/{code}")]
    public async Task<ActionResult<ProductResponse>> GetByBarcode(string code)
    {
        var barcode = code.Trim();
        var product = await _db.Products
            .Include(p => p.Category)
            .FirstOrDefaultAsync(p => p.Barcode == barcode);
        if (product is null)
        {
            return NotFound(new { message = "Bu barkodla ürün bulunamadı." });
        }
        return Ok(product.ToResponse());
    }

    [Authorize]
    [HttpPost]
    public async Task<ActionResult<ProductResponse>> Create(CreateProductDto dto)
    {
        var priceError = ValidatePrices(dto.PurchasePrice, dto.SalePrice, dto.StockQuantity);
        if (priceError is not null)
        {
            return BadRequest(new { message = priceError });
        }

        var barcode = dto.Barcode.Trim();
        if (await _db.Products.AnyAsync(p => p.Barcode == barcode))
        {
            return Conflict(new { message = "Bu barkodla kayıtlı bir ürün zaten var." });
        }

        var category = await ResolveCategoryAsync(dto.Category, dto.CategoryId);
        var now = DateTime.UtcNow;
        var product = new Product
        {
            Name = dto.Name.Trim(),
            Barcode = barcode,
            Brand = dto.Brand?.Trim() ?? "",
            Category = category,
            CategoryId = category?.Id,
            Unit = string.IsNullOrWhiteSpace(dto.Unit) ? "Adet" : dto.Unit.Trim(),
            PurchasePrice = dto.PurchasePrice,
            SalePrice = dto.SalePrice,
            StockQuantity = dto.StockQuantity,
            ImageUrl = string.IsNullOrWhiteSpace(dto.ImageUrl) ? null : dto.ImageUrl.Trim(),
            CreatedAt = now,
            UpdatedAt = now,
        };

        _db.Products.Add(product);
        _db.PriceHistory.Add(new PriceHistoryEntry
        {
            ProductId = product.Id,
            PurchasePrice = product.PurchasePrice,
            SalePrice = product.SalePrice,
            ChangedAt = now,
            Note = "Ürün eklendi",
        });

        await _db.SaveChangesAsync();
        return CreatedAtAction(nameof(GetById), new { id = product.Id }, product.ToResponse());
    }

    [Authorize]
    [HttpPut("{id:guid}")]
    public async Task<ActionResult<ProductResponse>> Update(Guid id, UpdateProductDto dto)
    {
        var product = await FindWithCategoryAsync(id);
        if (product is null)
        {
            return NotFound(new { message = "Ürün bulunamadı." });
        }

        var newPurchase = dto.PurchasePrice ?? product.PurchasePrice;
        var newSale = dto.SalePrice ?? product.SalePrice;
        var newStock = dto.StockQuantity ?? product.StockQuantity;
        var priceError = ValidatePrices(newPurchase, newSale, newStock);
        if (priceError is not null)
        {
            return BadRequest(new { message = priceError });
        }

        if (!string.IsNullOrWhiteSpace(dto.Barcode))
        {
            var barcode = dto.Barcode.Trim();
            if (barcode != product.Barcode &&
                await _db.Products.AnyAsync(p => p.Barcode == barcode))
            {
                return Conflict(new { message = "Bu barkodla kayıtlı bir ürün zaten var." });
            }
            product.Barcode = barcode;
        }

        if (dto.Name is not null)
        {
            product.Name = dto.Name.Trim();
        }
        if (dto.Brand is not null)
        {
            product.Brand = dto.Brand.Trim();
        }
        if (!string.IsNullOrWhiteSpace(dto.Unit))
        {
            product.Unit = dto.Unit.Trim();
        }
        if (dto.ImageUrl is not null)
        {
            product.ImageUrl = string.IsNullOrWhiteSpace(dto.ImageUrl) ? null : dto.ImageUrl.Trim();
        }
        if (dto.Category is not null || dto.CategoryId is not null)
        {
            var category = await ResolveCategoryAsync(dto.Category, dto.CategoryId);
            product.Category = category;
            product.CategoryId = category?.Id;
        }

        var priceChanged =
            newPurchase != product.PurchasePrice || newSale != product.SalePrice;
        product.PurchasePrice = newPurchase;
        product.SalePrice = newSale;
        product.StockQuantity = newStock;
        product.UpdatedAt = DateTime.UtcNow;

        if (priceChanged)
        {
            _db.PriceHistory.Add(new PriceHistoryEntry
            {
                ProductId = product.Id,
                PurchasePrice = product.PurchasePrice,
                SalePrice = product.SalePrice,
                ChangedAt = product.UpdatedAt,
                Note = "Fiyat güncellendi",
            });
        }

        await _db.SaveChangesAsync();
        return Ok(product.ToResponse());
    }

    [Authorize]
    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id)
    {
        var product = await _db.Products.FindAsync(id);
        if (product is null)
        {
            return NotFound(new { message = "Ürün bulunamadı." });
        }
        _db.Products.Remove(product);
        await _db.SaveChangesAsync();
        return NoContent();
    }

    [HttpGet("{id:guid}/price-history")]
    public async Task<ActionResult<IEnumerable<PriceHistoryResponse>>> GetPriceHistory(Guid id)
    {
        if (!await _db.Products.AnyAsync(p => p.Id == id))
        {
            return NotFound(new { message = "Ürün bulunamadı." });
        }
        var entries = await _db.PriceHistory
            .Where(h => h.ProductId == id)
            .OrderBy(h => h.ChangedAt)
            .ToListAsync();
        return Ok(entries.Select(h => h.ToResponse()).ToList());
    }

    [HttpGet("{id:guid}/market-prices")]
    public async Task<ActionResult<IEnumerable<MarketPriceResponse>>> GetMarketPrices(Guid id)
    {
        var barcode = await _db.Products
            .Where(p => p.Id == id)
            .Select(p => p.Barcode)
            .FirstOrDefaultAsync();
        if (barcode is null)
        {
            return NotFound(new { message = "Ürün bulunamadı." });
        }
        var prices = await _db.MarketPrices
            .Where(m => m.ProductId == id || m.Barcode == barcode)
            .OrderBy(m => m.Price)
            .ToListAsync();
        return Ok(prices.Select(m => m.ToResponse()).ToList());
    }

    private Task<Product?> FindWithCategoryAsync(Guid id) =>
        _db.Products
            .Include(p => p.Category)
            .FirstOrDefaultAsync(p => p.Id == id);

    private async Task<Category?> ResolveCategoryAsync(string? name, string? categoryId)
    {
        if (!string.IsNullOrWhiteSpace(categoryId) &&
            Guid.TryParse(categoryId, out var parsedId))
        {
            var byId = await _db.Categories.FindAsync(parsedId);
            if (byId is not null)
            {
                return byId;
            }
        }

        if (!string.IsNullOrWhiteSpace(name))
        {
            var trimmed = name.Trim();
            var existing = await _db.Categories.FirstOrDefaultAsync(c => c.Name == trimmed);
            if (existing is not null)
            {
                return existing;
            }
            var created = new Category { Name = trimmed };
            _db.Categories.Add(created);
            return created;
        }

        return null;
    }

    private static string? ValidatePrices(decimal purchase, decimal sale, decimal stock)
    {
        if (purchase < 0)
        {
            return "Alış fiyatı 0’dan küçük olamaz.";
        }
        if (sale <= 0)
        {
            return "Satış fiyatı 0’dan büyük olmalı.";
        }
        if (stock < 0)
        {
            return "Stok miktarı 0’dan küçük olamaz.";
        }
        return null;
    }
}
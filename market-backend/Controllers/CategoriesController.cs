using MarketApi.Data;
using Microsoft.AspNetCore.Authorization;
using MarketApi.DTOs;
using MarketApi.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace MarketApi.Controllers;

[ApiController]
[Route("api/categories")]
public class CategoriesController : ControllerBase
{
    private readonly MarketDbContext _db;

    public CategoriesController(MarketDbContext db)
    {
        _db = db;
    }

    [HttpGet]
    public async Task<ActionResult<IEnumerable<CategoryResponse>>> GetAll()
    {
        var categories = await _db.Categories.OrderBy(c => c.Name).ToListAsync();
        return Ok(categories.Select(c => c.ToResponse()).ToList());
    }

    [Authorize]
    [HttpPost]
    public async Task<ActionResult<CategoryResponse>> Create(CreateCategoryDto dto)
    {
        var name = dto.Name.Trim();
        if (await _db.Categories.AnyAsync(c => c.Name == name))
        {
            return Conflict(new { message = "Bu kategori zaten var." });
        }
        var category = new Category { Name = name };
        _db.Categories.Add(category);
        await _db.SaveChangesAsync();
        return CreatedAtAction(nameof(GetAll), null, category.ToResponse());
    }

    [Authorize]
    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id)
    {
        var category = await _db.Categories.FindAsync(id);
        if (category is null)
        {
            return NotFound(new { message = "Kategori bulunamadı." });
        }
        _db.Categories.Remove(category);
        await _db.SaveChangesAsync();
        return NoContent();
    }
}
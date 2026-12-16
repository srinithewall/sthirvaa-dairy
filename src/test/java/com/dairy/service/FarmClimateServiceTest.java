package com.dairy.service;

import com.dairy.model.Setting;
import com.dairy.repository.SettingRepository;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;

class FarmClimateServiceTest {

    @Test
    void thiRisesWithHeatAndHumidity() {
        assertTrue(FarmClimateService.thi(34, 25) > 78);
        assertTrue(FarmClimateService.thi(26, 40) < 74);
    }

    /** Live call to Open-Meteo; skipped when offline. */
    @Test
    void hoskoteClimateFromSettings() {
        SettingRepository repo = Mockito.mock(SettingRepository.class);
        Mockito.when(repo.findById("farm.location")).thenReturn(Optional.of(new Setting("farm.location", "Hoskote", "")));
        Mockito.when(repo.findById("farm.country")).thenReturn(Optional.empty());
        Map<String, Object> c;
        try {
            c = new FarmClimateService(repo).climate();
        } catch (IllegalStateException e) {
            Assumptions.abort("weather service unreachable");
            return;
        }
        assertEquals("Hoskote", c.get("place"));
        List<?> months = (List<?>) c.get("months");
        assertEquals(12, months.size());
        System.out.println(c);
    }
}

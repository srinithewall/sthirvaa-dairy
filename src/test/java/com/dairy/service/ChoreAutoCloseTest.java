package com.dairy.service;

import com.dairy.model.ActivityStatus;
import com.dairy.model.FarmActivity;
import com.dairy.model.FarmActivityLog;
import com.dairy.repo.FarmActivityLogRepository;
import com.dairy.repo.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.time.LocalDate;
import java.util.List;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * A self-closing chore with nothing due (no deworming, no Health Due item, no animal settling in)
 * must close on the sweep at any hour - not only inside the 8 am - 8 pm reminder window and not
 * only when a staff phone is registered. A manual chore stays open.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class ChoreAutoCloseTest {

    @Mock private FarmActivityService activityService;
    @Mock private FarmActivityLogRepository logRepository;
    @Mock private UserRepository userRepository;
    @Mock private PushNotificationService pushNotificationService;
    @InjectMocks private ChoreReminderService service;

    private static FarmActivity activity(long id, String systemKey) {
        FarmActivity a = new FarmActivity();
        a.setId(id);
        a.setSystemKey(systemKey);
        return a;
    }

    private static FarmActivityLog log(long id, long activityId) {
        FarmActivityLog l = new FarmActivityLog();
        l.setId(id);
        l.setActivityId(activityId);
        l.setDueDate(LocalDate.now(ChoreReminderService.ZONE));
        l.setStatus(ActivityStatus.PENDING);
        return l;
    }

    @Test
    void nothingDueClosesTheSystemChoreAndLeavesManualOnesOpen() {
        ChoreCompletionCheck nothingDue = mock(ChoreCompletionCheck.class);
        when(nothingDue.systemKey()).thenReturn("HERD_DEWORMING");
        when(nothingDue.isSatisfied(any())).thenReturn(true);
        when(nothingDue.completionNote(any())).thenReturn("Completed automatically");
        service.setCompletionChecks(List.of(nothingDue));

        FarmActivityLog deworming = log(1, 10);
        FarmActivityLog mosquito = log(2, 20);
        when(logRepository.findByDueDateLessThanEqualAndStatusIn(any(), anyList())).thenReturn(List.of(deworming, mosquito));
        when(activityService.latestPerRoutine(anyList())).thenAnswer(inv -> inv.getArgument(0));
        when(activityService.getActivity(10L)).thenReturn(activity(10, "HERD_DEWORMING"));
        when(activityService.getActivity(20L)).thenReturn(activity(20, null));
        when(userRepository.findAll()).thenReturn(List.of()); // no phones registered

        service.sweep();

        verify(activityService).updateLogStatus(eq(1L), eq(ActivityStatus.COMPLETED), isNull(), anyString(), isNull());
        verify(activityService, never()).updateLogStatus(eq(2L), any(), any(), any(), any());
    }

    @Test
    void somethingStillDueKeepsTheChoreOpen() {
        ChoreCompletionCheck stillDue = mock(ChoreCompletionCheck.class);
        when(stillDue.systemKey()).thenReturn("HERD_DEWORMING");
        when(stillDue.isSatisfied(any())).thenReturn(false);
        service.setCompletionChecks(List.of(stillDue));

        when(logRepository.findByDueDateLessThanEqualAndStatusIn(any(), anyList())).thenReturn(List.of(log(1, 10)));
        when(activityService.latestPerRoutine(anyList())).thenAnswer(inv -> inv.getArgument(0));
        when(activityService.getActivity(10L)).thenReturn(activity(10, "HERD_DEWORMING"));

        service.sweep();

        verify(activityService, never()).updateLogStatus(anyLong(), any(), any(), any(), any());
    }
}
